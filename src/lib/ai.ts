import { getErrorMessage, supabase } from '@/lib/supabase';
import type { GeminiKeyStatus } from '@/types/portfolio';

export type AiEnhanceTone = 'editorial' | 'concise' | 'technical' | 'executive';

export class AiEnhanceError extends Error {
  code?: string;

  constructor(message: string, code?: string) {
    super(message);
    this.name = 'AiEnhanceError';
    this.code = code;
  }
}

function toBool(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.trim().toLowerCase() === 'true';
  return false;
}

function parseKeyStatus(raw: unknown): GeminiKeyStatus {
  const item = Array.isArray(raw) ? raw[0] : raw;

  if (typeof item === 'boolean') {
    return { configured: item, updated_at: null };
  }

  if (item && typeof item === 'object') {
    const obj = item as {
      is_configured?: unknown;
      configured?: unknown;
      updated_at?: unknown;
    };
    const configured =
      obj.is_configured !== undefined
        ? toBool(obj.is_configured)
        : toBool(obj.configured);

    return {
      configured,
      updated_at: typeof obj.updated_at === 'string' ? obj.updated_at : null,
    };
  }

  return { configured: false, updated_at: null };
}

export function isMissingAiSchemaError(err: unknown): boolean {
  const message = getErrorMessage(err, '');
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  return (
    code === '42883' ||
    code === '42P01' ||
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    /has_gemini_api_key|set_gemini_api_key|cms_ai_memory/i.test(message)
  );
}

export async function fetchGeminiKeyStatus(): Promise<GeminiKeyStatus> {
  const { data, error } = await supabase.rpc('has_gemini_api_key');
  if (error) throw error;
  return parseKeyStatus(data);
}

export async function saveGeminiApiKey(apiKey: string): Promise<GeminiKeyStatus> {
  const cleaned = apiKey.trim();
  if (cleaned.length < 10) {
    throw new Error('Enter a valid Gemini API key before saving.');
  }
  const { data, error } = await supabase.rpc('set_gemini_api_key', {
    p_api_key: cleaned,
  });
  if (error) throw error;
  return parseKeyStatus(data);
}

export async function enhanceCmsContent(params: {
  text: string;
  fieldContext: string;
  tone?: AiEnhanceTone;
}): Promise<{ enhancedText: string; memoriesApplied: number }> {
  const draft = params.text.trim();
  if (!draft) {
    throw new AiEnhanceError('Enter draft text or bullet points first before enhancing.');
  }

  const { data: sessionData } = await supabase.auth.getSession();
  let session = sessionData.session;
  if (!session) {
    throw new AiEnhanceError('You must be signed in as an admin to use AI enhancement.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (session.expires_at && session.expires_at - nowSec < 30) {
    const { data: refreshed } = await supabase.auth.refreshSession();
    if (refreshed.session) {
      session = refreshed.session;
    }
  }

  const { data, error } = await supabase.functions.invoke('enhance-content', {
    headers: {
      Authorization: `Bearer ${session.access_token}`,
    },
    body: {
      text: draft,
      fieldContext: params.fieldContext,
      tone: params.tone || 'editorial',
    },
  });

  if (error) {
    const errName = (error as { name?: string }).name || '';
    let parsedMessage = error.message || 'AI enhancement request failed.';
    let parsedCode: string | undefined;

    const context = (error as { context?: Response }).context;
    if (context && typeof context.json === 'function') {
      try {
        const errBody = (await context.clone().json()) as {
          error?: unknown;
          code?: unknown;
        };
        if (typeof errBody?.error === 'string' && errBody.error.trim()) {
          parsedMessage = errBody.error.trim();
        }
        if (typeof errBody?.code === 'string') {
          parsedCode = errBody.code;
        }
      } catch {
        // Keep base error message
      }
    }

    if (
      errName === 'FunctionsFetchError' ||
      /failed to send a request to the edge function/i.test(parsedMessage)
    ) {
      parsedCode = 'EDGE_FUNCTION_UNREACHABLE';
      parsedMessage =
        'Could not reach the "enhance-content" Edge Function. Make sure it is deployed to Supabase (supabase functions deploy enhance-content --no-verify-jwt).';
    } else if (!parsedCode && /gemini api key is not configured/i.test(parsedMessage)) {
      parsedCode = 'GEMINI_KEY_MISSING';
    }

    throw new AiEnhanceError(parsedMessage, parsedCode);
  }

  const payload = data as {
    enhancedText?: unknown;
    memoriesApplied?: unknown;
    error?: unknown;
    code?: unknown;
  } | null;

  if (payload && typeof payload.error === 'string' && payload.error.trim()) {
    throw new AiEnhanceError(
      payload.error.trim(),
      typeof payload.code === 'string' ? payload.code : undefined
    );
  }

  const enhancedText =
    payload && typeof payload.enhancedText === 'string' ? payload.enhancedText.trim() : '';

  if (!enhancedText) {
    throw new AiEnhanceError('Gemini returned an empty enhancement.');
  }

  return {
    enhancedText,
    memoriesApplied:
      payload && typeof payload.memoriesApplied === 'number' ? payload.memoriesApplied : 0,
  };
}
