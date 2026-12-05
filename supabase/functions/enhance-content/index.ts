import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-supabase-api-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
};

const GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
] as const;

interface EnhanceRequestBody {
  text?: string;
  fieldContext?: string;
  tone?: string;
}

interface AiMemoryRow {
  category: string;
  title: string;
  memory_text: string;
}

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function buildToneDirective(tone?: string): string {
  switch ((tone || 'editorial').trim().toLowerCase()) {
    case 'concise':
      return 'Tighten wording for maximum clarity and brevity while retaining every key technical detail.';
    case 'technical':
      return 'Emphasize concrete system architecture, invariants, protocols, and engineering rigor.';
    case 'executive':
      return 'Highlight business impact, technical leadership scope, reliability outcomes, and strategic clarity.';
    case 'editorial':
    default:
      return 'Use a calm, high-craft editorial engineering voice: precise, restrained, credible, and readable.';
  }
}

function stripAccidentalWrapping(raw: string): string {
  let out = raw.trim();
  if (out.startsWith('```') && out.endsWith('```')) {
    out = out.replace(/^```[a-zA-Z]*\n?/, '').replace(/\n?```$/, '').trim();
  }
  return out;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: 'Supabase Edge Function env is incomplete' }, 500);
    }

    const authHeader = req.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) {
      return jsonResponse({ error: 'Missing Authorization bearer token' }, 401);
    }

    // Verify authenticated CMS admin session
    const authClient = createClient(
      supabaseUrl,
      supabaseAnonKey || serviceRoleKey,
      {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false, autoRefreshToken: false },
      }
    );

    const {
      data: { user },
      error: authError,
    } = await authClient.auth.getUser(token);

    if (authError || !user) {
      return jsonResponse({ error: 'Unauthorized: valid authenticated session required' }, 401);
    }

    const body = (await req.json()) as EnhanceRequestBody;
    const sourceText = (body.text || '').trim();
    const fieldContext = (body.fieldContext || 'Portfolio content field').trim();
    const tone = (body.tone || 'editorial').trim();

    if (!sourceText) {
      return jsonResponse({ error: 'Draft text is required before enhancing.' }, 400);
    }
    if (sourceText.length > 20000) {
      return jsonResponse({ error: 'Input text exceeds 20,000 character limit.' }, 400);
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // Fetch Gemini API key from Supabase Vault using service role
    let geminiApiKey = '';
    const { data: rpcKey, error: rpcErr } = await supabaseAdmin.rpc(
      'get_gemini_api_key_for_service'
    );

    if (!rpcErr && typeof rpcKey === 'string') {
      geminiApiKey = rpcKey.trim();
    } else {
      const { data: vaultRow } = await supabaseAdmin
        .schema('vault')
        .from('decrypted_secrets')
        .select('decrypted_secret')
        .eq('name', 'gemini_api_key')
        .maybeSingle();

      if (
        vaultRow &&
        typeof (vaultRow as { decrypted_secret?: unknown }).decrypted_secret === 'string'
      ) {
        geminiApiKey = ((vaultRow as { decrypted_secret: string }).decrypted_secret || '').trim();
      }
    }

    if (!geminiApiKey) {
      return jsonResponse(
        {
          error: 'Gemini API key is not configured in Supabase Vault. Save one in Profile & Security.',
          code: 'GEMINI_KEY_MISSING',
        },
        400
      );
    }

    // Fetch active memories from public.cms_ai_memory
    const { data: memoryRows, error: memoryError } = await supabaseAdmin
      .from('cms_ai_memory')
      .select('category, title, memory_text')
      .eq('is_active', true)
      .order('updated_at', { ascending: false })
      .limit(40);

    const memories: AiMemoryRow[] =
      !memoryError && Array.isArray(memoryRows) ? (memoryRows as AiMemoryRow[]) : [];

    const styleMemories = memories.filter(
      (m) => m.category.trim().toLowerCase() === 'style'
    );
    const factMemories = memories.filter(
      (m) => m.category.trim().toLowerCase() !== 'style'
    );

    const styleBlock =
      styleMemories.length > 0
        ? styleMemories
            .map((m) => `- ${m.title}: ${m.memory_text}`)
            .join('\n')
        : '- Write in a crisp, grounded, high-craft systems engineering voice without buzzwords.';

    const factBlock =
      factMemories.length > 0
        ? factMemories
            .map((m) => `- [${m.category}] ${m.title}: ${m.memory_text}`)
            .join('\n')
        : '- No extra profile facts stored yet; rely strictly on the provided draft.';

    const systemPrompt = [
      'You are an editorial engineering writing assistant for Chanukya Chintada’s personal portfolio CMS.',
      'Rewrite and polish the user’s draft text for the specified CMS field.',
      '',
      'STYLE & VOICE MEMORY:',
      styleBlock,
      '',
      'BACKGROUND & PROFILE MEMORY (use only when relevant; never fabricate new employers, metrics, or claims):',
      factBlock,
      '',
      'OUTPUT RULES:',
      '- Return ONLY the final enhanced text ready to drop directly into the field.',
      '- Do NOT include commentary, preambles ("Here is..."), surrounding quotes, or markdown code fences.',
      '- If the field context specifies bullet lines (one per line), output one concise line per bullet without leading markdown symbols.',
      `- Tone guidance: ${buildToneDirective(tone)}`,
    ].join('\n');

    const userPrompt = [
      `Target CMS Field: ${fieldContext}`,
      `Requested Tone: ${tone}`,
      '',
      'Draft Text to Enhance:',
      sourceText,
    ].join('\n');

    let geminiRes: Response | null = null;
    let lastErrText = '';
    for (const model of GEMINI_MODELS) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': geminiApiKey,
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: systemPrompt }],
          },
          contents: [
            {
              role: 'user',
              parts: [{ text: userPrompt }],
            },
          ],
          generationConfig: {
            temperature: 0.35,
            maxOutputTokens: 1200,
          },
        }),
      });

      if (res.ok) {
        geminiRes = res;
        break;
      }

      lastErrText = await res.text();
      if (res.status !== 404) {
        geminiRes = res;
        break;
      }
    }

    if (!geminiRes || !geminiRes.ok) {
      const status = geminiRes ? geminiRes.status : 502;
      let detail = `Gemini API error (${status})`;
      try {
        const parsed = JSON.parse(lastErrText) as { error?: { message?: string } };
        if (parsed?.error?.message) {
          detail = parsed.error.message;
        }
      } catch {
        // Keep HTTP status fallback without exposing secrets
      }
      return jsonResponse({ error: detail }, 502);
    }

    const geminiJson = (await geminiRes.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };

    const rawOutput = (geminiJson.candidates?.[0]?.content?.parts || [])
      .map((part) => part.text || '')
      .join('')
      .trim();

    const enhancedText = stripAccidentalWrapping(rawOutput);
    if (!enhancedText) {
      return jsonResponse({ error: 'Gemini returned an empty response.' }, 502);
    }

    return jsonResponse({
      enhancedText,
      memoriesApplied: memories.length,
    });
  } catch (err) {
    console.error('[enhance-content] Unexpected failure:', err);
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Unexpected enhance-content error' },
      500
    );
  }
});
