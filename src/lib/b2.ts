import { getErrorMessage, supabase } from '@/lib/supabase';
import type { B2BackupItem, B2ConfigStatus } from '@/types/portfolio';

export class B2StorageError extends Error {
  code?: string;

  constructor(message: string, code?: string) {
    super(message);
    this.name = 'B2StorageError';
    this.code = code;
  }
}

export function isMissingB2SchemaError(err: unknown): boolean {
  const msg = getErrorMessage(err, '');
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  return (
    code === '42883' ||
    code === 'PGRST202' ||
    /has_b2_config|set_b2_config|get_b2_config_for_service/i.test(msg)
  );
}

export async function fetchB2ConfigStatus(): Promise<B2ConfigStatus> {
  const { data, error } = await supabase.rpc('has_b2_config');
  if (error) throw error;

  const row = Array.isArray(data) ? data[0] : data;
  if (row && typeof row === 'object') {
    const obj = row as Record<string, unknown>;
    return {
      is_configured: Boolean(obj.is_configured),
      bucket_name: String(obj.bucket_name || ''),
      endpoint: String(obj.endpoint || ''),
      public_base_url: String(obj.public_base_url || ''),
      updated_at: typeof obj.updated_at === 'string' ? obj.updated_at : null,
    };
  }

  return {
    is_configured: false,
    bucket_name: '',
    endpoint: '',
    public_base_url: '',
    updated_at: null,
  };
}

export function normalizeB2EndpointUrl(raw: string): string {
  let cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) return '';

  // Fix accidental repeated/typo schemes such as "hthttps://" or "https://https://"
  cleaned = cleaned
    .replace(/^(?:ht)+https?:\/\//i, 'https://')
    .replace(/^https?:\/\/https?:\/\//i, 'https://')
    .replace(/^https?:\/+/i, (m) => (m.toLowerCase().startsWith('http://') ? 'http://' : 'https://'));

  if (!/^https?:\/\//i.test(cleaned)) {
    cleaned = `https://${cleaned}`;
  }

  return cleaned.replace(/\/+$/, '');
}

export async function saveB2Config(params: {
  keyId: string;
  appKey: string;
  bucketName: string;
  endpoint: string;
  publicBaseUrl: string;
}): Promise<{ endpoint: string; publicBaseUrl: string }> {
  const cleanEndpoint = normalizeB2EndpointUrl(params.endpoint);
  if (!cleanEndpoint) {
    throw new Error('Valid S3 Endpoint URL is required.');
  }
  try {
    const parsed = new URL(cleanEndpoint);
    if (!parsed.hostname) throw new Error('Invalid endpoint host');
  } catch {
    throw new Error('Enter a valid S3 Endpoint URL (e.g. https://s3.us-west-004.backblazeb2.com).');
  }

  const cleanPublicBase = params.publicBaseUrl.trim()
    ? normalizeB2EndpointUrl(params.publicBaseUrl)
    : '';

  const { error } = await supabase.rpc('set_b2_config', {
    p_key_id: params.keyId.trim(),
    p_app_key: params.appKey.trim(),
    p_bucket_name: params.bucketName.trim(),
    p_endpoint: cleanEndpoint,
    p_public_base_url: cleanPublicBase,
  });
  if (error) throw error;

  return { endpoint: cleanEndpoint, publicBaseUrl: cleanPublicBase };
}

async function getFreshAccessToken(): Promise<string> {
  const { data: sessionData } = await supabase.auth.getSession();
  let session = sessionData.session;
  if (!session) {
    throw new B2StorageError('Admin authentication required.');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (session.expires_at && session.expires_at - nowSec < 30) {
    const { data: refreshed } = await supabase.auth.refreshSession();
    if (refreshed.session) {
      session = refreshed.session;
    }
  }
  return session.access_token;
}

async function invokeB2Storage<T extends Record<string, unknown>>(
  body: Record<string, unknown>
): Promise<T> {
  const token = await getFreshAccessToken();
  const { data, error } = await supabase.functions.invoke('b2-storage', {
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body,
  });

  if (error) {
    const errName = (error as { name?: string }).name || '';
    let message = error.message || 'Backblaze B2 Edge Function failed.';
    let code: string | undefined;

    const context = (error as { context?: Response }).context;
    if (context && typeof context.json === 'function') {
      try {
        const errJson = (await context.clone().json()) as {
          error?: unknown;
          code?: unknown;
        };
        if (typeof errJson?.error === 'string' && errJson.error.trim()) {
          message = errJson.error.trim();
        }
        if (typeof errJson?.code === 'string') {
          code = errJson.code;
        }
      } catch {
        // Keep base message
      }
    }

    if (
      errName === 'FunctionsFetchError' ||
      /failed to send a request to the edge function/i.test(message)
    ) {
      throw new B2StorageError(
        'Edge Function "b2-storage" is unreachable or not deployed yet. Deploy supabase/functions/b2-storage/index.ts with --no-verify-jwt.',
        'EDGE_FUNCTION_UNREACHABLE'
      );
    }

    throw new B2StorageError(message, code);
  }

  const payload = data as (T & { error?: unknown; code?: unknown }) | null;
  if (payload && typeof payload.error === 'string' && payload.error.trim()) {
    throw new B2StorageError(
      payload.error.trim(),
      typeof payload.code === 'string' ? payload.code : undefined
    );
  }

  return (payload || {}) as T;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      resolve(result);
    };
    reader.readAsDataURL(file);
  });
}

export async function uploadBlogMediaToB2(
  file: File,
  kind: 'cover' | 'inline'
): Promise<{ url: string; key: string }> {
  const base64Data = await fileToBase64(file);
  const res = await invokeB2Storage<{ url?: string; key?: string }>({
    action: 'upload-media',
    kind,
    fileName: file.name,
    contentType: file.type || 'image/png',
    base64Data,
  });

  if (!res.url) {
    throw new B2StorageError('Backblaze B2 did not return an uploaded media URL.');
  }
  return { url: res.url, key: res.key || '' };
}

export async function triggerCmsBackupToB2(): Promise<{
  key: string;
  fileName: string;
  sizeBytes: number;
  exportedAt: string;
  rowCounts: Record<string, number>;
}> {
  const res = await invokeB2Storage<{
    key?: string;
    fileName?: string;
    sizeBytes?: number;
    exportedAt?: string;
    rowCounts?: Record<string, number>;
  }>({ action: 'backup-now' });

  return {
    key: res.key || '',
    fileName: res.fileName || 'backup.json',
    sizeBytes: res.sizeBytes || 0,
    exportedAt: res.exportedAt || new Date().toISOString(),
    rowCounts: res.rowCounts || {},
  };
}

export async function listCmsBackupsInB2(): Promise<B2BackupItem[]> {
  const res = await invokeB2Storage<{ backups?: B2BackupItem[] }>({
    action: 'list-backups',
  });
  return Array.isArray(res.backups) ? res.backups : [];
}

export async function getBackupDownloadUrlInB2(key: string): Promise<string> {
  const res = await invokeB2Storage<{ downloadUrl?: string }>({
    action: 'get-backup-download-url',
    key,
  });
  if (!res.downloadUrl) {
    throw new B2StorageError('Failed to generate signed download URL.');
  }
  return res.downloadUrl;
}
