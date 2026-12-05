import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-supabase-api-version',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
};

interface B2Config {
  key_id: string;
  app_key: string;
  bucket_name: string;
  endpoint: string;
  public_base_url: string;
}

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function toHex(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return toHex(digest);
}

async function hmacSha256(
  keyBytes: Uint8Array | ArrayBuffer,
  message: string
): Promise<ArrayBuffer> {
  const rawKey = keyBytes instanceof Uint8Array ? keyBytes : new Uint8Array(keyBytes);
  const keyCopy = new Uint8Array(rawKey.byteLength);
  keyCopy.set(rawKey);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyCopy.buffer,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const msgBytes = new TextEncoder().encode(message);
  return crypto.subtle.sign('HMAC', cryptoKey, msgBytes);
}

async function getSigningKey(
  secretKey: string,
  dateStamp: string,
  region: string,
  service = 's3'
): Promise<ArrayBuffer> {
  const kDate = await hmacSha256(new TextEncoder().encode(`AWS4${secretKey}`), dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, service);
  return hmacSha256(kService, 'aws4_request');
}

function normalizeEndpoint(raw: string): URL {
  const trimmed = raw.trim().replace(/\/+$/, '');
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return new URL(withScheme);
}

function deriveRegionFromHost(host: string): string {
  const b2Match = host.match(/^s3\.([a-z0-9-]+)\.backblazeb2\.com$/i);
  if (b2Match && b2Match[1]) return b2Match[1].toLowerCase();
  const awsMatch = host.match(/\.([a-z]{2}-[a-z]+-\d+)\./i);
  if (awsMatch && awsMatch[1]) return awsMatch[1].toLowerCase();
  return 'us-west-004';
}

function encodeUriRfc3986(str: string): string {
  return encodeURIComponent(str).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function encodeS3Key(key: string): string {
  return key
    .replace(/^\/+/, '')
    .split('/')
    .map((seg) => encodeUriRfc3986(seg))
    .join('/');
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

async function signS3Request(params: {
  method: 'GET' | 'PUT';
  config: B2Config;
  objectKey?: string;
  queryParams?: Record<string, string>;
  payload: Uint8Array | string;
  contentType?: string;
}): Promise<{ url: string; headers: Record<string, string> }> {
  const endpointUrl = normalizeEndpoint(params.config.endpoint);
  const host = endpointUrl.host;
  const region = deriveRegionFromHost(host);
  const { amzDate, dateStamp } = formatAmzDate(new Date());

  const cleanBucket = encodeUriRfc3986(params.config.bucket_name.trim());
  const cleanKeyPath = params.objectKey ? `/${encodeS3Key(params.objectKey)}` : '';
  const canonicalUri = `/${cleanBucket}${cleanKeyPath}`;

  const sortedQueryKeys = Object.keys(params.queryParams || {}).sort();
  const canonicalQuery = sortedQueryKeys
    .map((k) => `${encodeUriRfc3986(k)}=${encodeUriRfc3986(params.queryParams![k])}`)
    .join('&');

  const payloadHash = await sha256Hex(params.payload);

  const headerMap: Record<string, string> = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (params.contentType) {
    headerMap['content-type'] = params.contentType;
  }

  const sortedHeaders = Object.keys(headerMap).sort();
  const canonicalHeaders = sortedHeaders.map((k) => `${k}:${headerMap[k]}\n`).join('');
  const signedHeaders = sortedHeaders.join(';');

  const canonicalRequest = [
    params.method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join('\n');

  const signingKey = await getSigningKey(params.config.app_key, dateStamp, region, 's3');
  const signature = toHex(await hmacSha256(signingKey, stringToSign));

  const authorization = `AWS4-HMAC-SHA256 Credential=${params.config.key_id}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const url = `${endpointUrl.origin}${canonicalUri}${canonicalQuery ? `?${canonicalQuery}` : ''}`;
  const outHeaders: Record<string, string> = {
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    Authorization: authorization,
  };
  if (params.contentType) {
    outHeaders['Content-Type'] = params.contentType;
  }

  return { url, headers: outHeaders };
}

async function createPresignedGetUrl(params: {
  config: B2Config;
  objectKey: string;
  expiresSeconds?: number;
}): Promise<string> {
  const endpointUrl = normalizeEndpoint(params.config.endpoint);
  const host = endpointUrl.host;
  const region = deriveRegionFromHost(host);
  const { amzDate, dateStamp } = formatAmzDate(new Date());
  const expires = String(params.expiresSeconds ?? 300);

  const cleanBucket = encodeUriRfc3986(params.config.bucket_name.trim());
  const canonicalUri = `/${cleanBucket}/${encodeS3Key(params.objectKey)}`;
  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;

  const queryParams: Record<string, string> = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${params.config.key_id}/${credentialScope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': expires,
    'X-Amz-SignedHeaders': 'host',
  };

  const canonicalQuery = Object.keys(queryParams)
    .sort()
    .map((k) => `${encodeUriRfc3986(k)}=${encodeUriRfc3986(queryParams[k])}`)
    .join('&');

  const canonicalRequest = [
    'GET',
    canonicalUri,
    canonicalQuery,
    `host:${host}\n`,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join('\n');

  const signingKey = await getSigningKey(params.config.app_key, dateStamp, region, 's3');
  const signature = toHex(await hmacSha256(signingKey, stringToSign));

  return `${endpointUrl.origin}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

function decodeBase64ToBytes(base64: string): Uint8Array {
  const cleaned = base64.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function inferImageContentType(key: string, headerType?: string | null): string {
  const cleanHeader = (headerType || '').split(';')[0].trim().toLowerCase();
  if (cleanHeader && cleanHeader !== 'application/octet-stream' && cleanHeader !== 'binary/octet-stream') {
    return cleanHeader;
  }
  const lower = key.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.avif')) return 'image/avif';
  return 'application/octet-stream';
}

async function loadVaultB2Config(
  supabaseUrl: string,
  serviceRoleKey: string
): Promise<B2Config | null> {
  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: rpcCfg, error: rpcErr } = await supabaseAdmin.rpc(
    'get_b2_config_for_service'
  );
  if (!rpcErr && rpcCfg && typeof rpcCfg === 'object') {
    return rpcCfg as B2Config;
  }

  const { data: vaultRow } = await supabaseAdmin
    .schema('vault')
    .from('decrypted_secrets')
    .select('decrypted_secret')
    .eq('name', 'backblaze_b2_config')
    .maybeSingle();
  const rawSecret = (vaultRow as { decrypted_secret?: string } | null)?.decrypted_secret;
  if (rawSecret) {
    return JSON.parse(rawSecret) as B2Config;
  }

  return null;
}

function parseXmlTag(block: string, tag: string): string {
  const m = block.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i'));
  return m && m[1] ? m[1].trim() : '';
}

function parseListObjectsXml(xml: string) {
  const items: Array<{ key: string; lastModified: string; size: number }> = [];
  const matches = xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/gi);
  for (const m of matches) {
    const block = m[1] || '';
    const key = parseXmlTag(block, 'Key');
    if (!key) continue;
    items.push({
      key,
      lastModified: parseXmlTag(block, 'LastModified'),
      size: Number(parseXmlTag(block, 'Size')) || 0,
    });
  }
  return items.sort((a, b) => b.lastModified.localeCompare(a.lastModified));
}

const BACKUP_TABLES = [
  'site_sections',
  'profile_links',
  'skills',
  'experience',
  'projects',
  'achievements',
  'publications',
  'certifications',
  'blog_posts',
  'blog_giscus_config',
  'cms_ai_memory',
  'legal_documents',
] as const;

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: 'Supabase Edge Function env incomplete' }, 500);
  }

  // Public read-only proxy for blog/ media stored in the Private B2 bucket
  if (req.method === 'GET') {
    try {
      const reqUrl = new URL(req.url);
      let rawKey = reqUrl.searchParams.get('key') || '';
      if (!rawKey) {
        const pathMatch = reqUrl.pathname.match(/\/b2-storage\/(.+)$/i);
        if (pathMatch && pathMatch[1]) {
          rawKey = decodeURIComponent(pathMatch[1]);
        }
      }

      const key = rawKey.replace(/^\/+/, '').trim();
      if (!key || key.includes('..') || key.includes('\\')) {
        return jsonResponse({ error: 'Invalid media key' }, 400);
      }

      // Strictly scope public GET proxy to blog/ objects; block backups/ and everything else
      if (!key.startsWith('blog/')) {
        return jsonResponse(
          { error: 'Forbidden: only blog/ media paths can be accessed via this proxy.' },
          403
        );
      }

      const b2Config = await loadVaultB2Config(supabaseUrl, serviceRoleKey);
      if (
        !b2Config ||
        !b2Config.key_id?.trim() ||
        !b2Config.app_key?.trim() ||
        !b2Config.bucket_name?.trim() ||
        !b2Config.endpoint?.trim()
      ) {
        return jsonResponse({ error: 'Backblaze B2 is not configured.' }, 404);
      }

      const signed = await signS3Request({
        method: 'GET',
        config: b2Config,
        objectKey: key,
        payload: '',
      });

      const b2Res = await fetch(signed.url, {
        method: 'GET',
        headers: signed.headers,
      });

      if (!b2Res.ok) {
        if (b2Res.status === 404) {
          return jsonResponse({ error: 'Media object not found' }, 404);
        }
        return jsonResponse({ error: `Failed to fetch media from B2 (${b2Res.status})` }, 502);
      }

      const contentType = inferImageContentType(key, b2Res.headers.get('content-type'));
      const headers = new Headers({
        ...corsHeaders,
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      });
      if (contentType === 'image/svg+xml') {
        headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
      }

      return new Response(b2Res.body, {
        status: 200,
        headers,
      });
    } catch (err) {
      console.error('[b2-storage GET] Proxy failure:', err);
      return jsonResponse({ error: 'Failed to stream media from Backblaze B2' }, 500);
    }
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const authHeader = req.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) {
      return jsonResponse({ error: 'Missing Authorization bearer token' }, 401);
    }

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
      return jsonResponse({ error: 'Unauthorized: authenticated admin required' }, 401);
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // Load Backblaze B2 credentials from Vault
    const b2Config = await loadVaultB2Config(supabaseUrl, serviceRoleKey);

    if (
      !b2Config ||
      !b2Config.key_id?.trim() ||
      !b2Config.app_key?.trim() ||
      !b2Config.bucket_name?.trim() ||
      !b2Config.endpoint?.trim()
    ) {
      return jsonResponse(
        {
          error:
            'Backblaze B2 credentials are not configured yet. Add them in Profile & Security → Backblaze B2 Storage & Backups.',
          code: 'B2_NOT_CONFIGURED',
        },
        400
      );
    }

    // Parse body (JSON or multipart/form-data)
    const contentTypeHeader = req.headers.get('content-type') || '';
    let action = '';
    let bodyJson: Record<string, unknown> = {};
    let uploadBytes: Uint8Array | null = null;
    let uploadFileName = '';
    let uploadContentType = 'application/octet-stream';
    let uploadKind: 'cover' | 'inline' = 'inline';

    if (contentTypeHeader.includes('multipart/form-data')) {
      const form = await req.formData();
      action = String(form.get('action') || 'upload-media');
      uploadKind = form.get('kind') === 'cover' ? 'cover' : 'inline';
      const file = form.get('file');
      if (file instanceof File) {
        uploadFileName = file.name;
        uploadContentType = file.type || 'application/octet-stream';
        uploadBytes = new Uint8Array(await file.arrayBuffer());
      }
    } else {
      bodyJson = (await req.json()) as Record<string, unknown>;
      action = String(bodyJson.action || '');
      if (action === 'upload-media') {
        uploadKind = bodyJson.kind === 'cover' ? 'cover' : 'inline';
        uploadFileName = String(bodyJson.fileName || 'image.png');
        uploadContentType = String(bodyJson.contentType || 'image/png');
        const b64 = String(bodyJson.base64Data || '');
        if (b64) {
          uploadBytes = decodeBase64ToBytes(b64);
        }
      }
    }

    if (action === 'upload-media') {
      if (!uploadBytes || uploadBytes.byteLength === 0) {
        return jsonResponse({ error: 'Image file payload is required.' }, 400);
      }
      if (uploadBytes.byteLength > 15 * 1024 * 1024) {
        return jsonResponse({ error: 'Image exceeds 15MB upload limit.' }, 400);
      }

      const safeName = uploadFileName.replace(/[^a-zA-Z0-9._-]/g, '_') || 'asset.png';
      const folder = uploadKind === 'cover' ? 'blog/covers' : 'blog/inline';
      const objectKey = `${folder}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${safeName}`;

      const signed = await signS3Request({
        method: 'PUT',
        config: b2Config,
        objectKey,
        payload: uploadBytes,
        contentType: uploadContentType,
      });

      const bodyCopy = new Uint8Array(uploadBytes.byteLength);
      bodyCopy.set(uploadBytes);
      const putRes = await fetch(signed.url, {
        method: 'PUT',
        headers: signed.headers,
        body: bodyCopy.buffer,
      });

      if (!putRes.ok) {
        const errBody = await putRes.text();
        return jsonResponse(
          { error: `Backblaze B2 upload failed (${putRes.status}): ${errBody.slice(0, 240)}` },
          502
        );
      }

      return jsonResponse({
        ok: true,
        key: objectKey,
        url: `/media/b2/${objectKey}`,
        proxyUrl: `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/b2-storage?key=${encodeURIComponent(objectKey)}`,
      });
    }

    if (action === 'backup-now') {
      const exportedAt = new Date().toISOString();
      const isoSafe = exportedAt.replace(/[:.]/g, '-');
      const tablesData: Record<string, unknown[]> = {};
      const rowCounts: Record<string, number> = {};
      const warnings: string[] = [];

      await Promise.all(
        BACKUP_TABLES.map(async (tableName) => {
          const { data, error } = await supabaseAdmin.from(tableName).select('*');
          if (error) {
            warnings.push(`${tableName}: ${error.message}`);
            tablesData[tableName] = [];
            rowCounts[tableName] = 0;
          } else {
            const rows = Array.isArray(data) ? data : [];
            tablesData[tableName] = rows;
            rowCounts[tableName] = rows.length;
          }
        })
      );

      const snapshot = {
        schema_version: 1,
        exported_at: exportedAt,
        exported_by: user.email || user.id,
        row_counts: rowCounts,
        warnings,
        tables: tablesData,
      };

      const jsonBytes = new TextEncoder().encode(JSON.stringify(snapshot, null, 2));
      const objectKey = `backups/portfolio-cms-backup-${isoSafe}.json`;

      const signed = await signS3Request({
        method: 'PUT',
        config: b2Config,
        objectKey,
        payload: jsonBytes,
        contentType: 'application/json',
      });

      const putRes = await fetch(signed.url, {
        method: 'PUT',
        headers: signed.headers,
        body: jsonBytes.buffer,
      });

      if (!putRes.ok) {
        const errBody = await putRes.text();
        return jsonResponse(
          { error: `Backblaze B2 backup upload failed (${putRes.status}): ${errBody.slice(0, 240)}` },
          502
        );
      }

      return jsonResponse({
        ok: true,
        key: objectKey,
        fileName: objectKey.split('/').pop(),
        sizeBytes: jsonBytes.byteLength,
        exportedAt,
        rowCounts,
        warnings,
      });
    }

    if (action === 'list-backups') {
      const signed = await signS3Request({
        method: 'GET',
        config: b2Config,
        queryParams: {
          'list-type': '2',
          'max-keys': '25',
          prefix: 'backups/',
        },
        payload: '',
      });

      const listRes = await fetch(signed.url, {
        method: 'GET',
        headers: signed.headers,
      });

      if (!listRes.ok) {
        const errBody = await listRes.text();
        return jsonResponse(
          { error: `Failed to list Backblaze backups (${listRes.status}): ${errBody.slice(0, 240)}` },
          502
        );
      }

      const xml = await listRes.text();
      const backups = parseListObjectsXml(xml);
      return jsonResponse({ ok: true, backups });
    }

    if (action === 'get-backup-download-url') {
      const key = String(bodyJson.key || '').trim();
      if (!key || !key.startsWith('backups/') || key.includes('..')) {
        return jsonResponse({ error: 'Valid backup key under backups/ is required.' }, 400);
      }
      const downloadUrl = await createPresignedGetUrl({
        config: b2Config,
        objectKey: key,
        expiresSeconds: 300,
      });
      return jsonResponse({ ok: true, downloadUrl, expiresInSeconds: 300 });
    }

    return jsonResponse(
      {
        error:
          'Unsupported action. Use upload-media, backup-now, list-backups, or get-backup-download-url.',
      },
      400
    );
  } catch (err) {
    console.error('[b2-storage] Unexpected failure:', err);
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Unexpected b2-storage failure' },
      500
    );
  }
});
