import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-hub-signature-256, x-github-event, x-webhook-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

async function computeHmacSha256Hex(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed.' }, 405);
  }

  const webhookSecret = (
    Deno.env.get('GITHUB_WEBHOOK_SECRET') ||
    Deno.env.get('GISCUS_WEBHOOK_SECRET') ||
    ''
  ).trim();

  if (!webhookSecret) {
    console.error('[giscus-webhook] Missing GITHUB_WEBHOOK_SECRET / GISCUS_WEBHOOK_SECRET.');
    return jsonResponse(
      { ok: false, code: 'WEBHOOK_SECRET_NOT_CONFIGURED', error: 'Webhook secret not configured.' },
      503
    );
  }

  const rawBody = await req.text();
  const hubSig = (req.headers.get('x-hub-signature-256') || '').trim();
  const directSecret = (req.headers.get('x-webhook-secret') || '').trim();

  let verified = false;
  if (hubSig.startsWith('sha256=')) {
    const providedHex = hubSig.slice(7).toLowerCase();
    const expectedHex = await computeHmacSha256Hex(webhookSecret, rawBody);
    verified = timingSafeEqual(providedHex, expectedHex);
  } else if (directSecret) {
    verified = timingSafeEqual(directSecret, webhookSecret);
  }

  if (!verified) {
    return jsonResponse(
      { ok: false, code: 'INVALID_SIGNATURE', error: 'Invalid webhook signature.' },
      401
    );
  }

  const eventName = (req.headers.get('x-github-event') || 'discussion_comment').toLowerCase();
  if (eventName === 'ping') {
    return jsonResponse({ ok: true, message: 'Pong' });
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid JSON payload.' }, 400);
  }

  const action = String(payload.action || '').toLowerCase();
  if (
    eventName === 'discussion_comment' &&
    action !== 'created' &&
    action !== 'edited'
  ) {
    return jsonResponse({ ok: true, skipped: true, reason: `Ignored action: ${action}` });
  }
  if (eventName === 'discussion' && action !== 'created') {
    return jsonResponse({ ok: true, skipped: true, reason: `Ignored action: ${action}` });
  }

  const discussion = (payload.discussion || {}) as {
    title?: string;
    html_url?: string;
    number?: number;
  };
  const comment = (payload.comment || {}) as {
    body?: string;
    html_url?: string;
    user?: { login?: string };
  };
  const sender = (payload.sender || {}) as { login?: string };

  const author = comment.user?.login || sender.login || 'GitHub user';
  const discTitle = (discussion.title || 'Blog discussion').trim();
  const excerpt = String(comment.body || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);

  const title =
    eventName === 'discussion'
      ? `New blog discussion by ${author}`
      : `New comment by ${author} on "${discTitle.slice(0, 60)}"`;

  const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ ok: false, error: 'Server configuration incomplete.' }, 500);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { error: insertErr } = await admin.from('notifications').insert({
    type: 'giscus',
    title,
    body: excerpt || discTitle,
    link_path: 'blog',
    metadata: {
      event: eventName,
      action,
      author,
      discussion_title: discTitle,
      discussion_number: discussion.number ?? null,
      url: comment.html_url || discussion.html_url || null,
    },
  });

  if (insertErr) {
    console.error('[giscus-webhook] Insert error:', insertErr.message);
    return jsonResponse({ ok: false, error: 'Failed to record notification.' }, 500);
  }

  return jsonResponse({ ok: true });
});
