import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function respond(
  acceptJson: boolean,
  ok: boolean,
  title: string,
  message: string,
  status: number,
  siteUrl: string
) {
  if (acceptJson) {
    return new Response(JSON.stringify({ ok, message }), {
      status,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }
  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${title} — Chanukya Chintada</title>
  </head>
  <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background:#f8f9fa; color:#0f1115; display:flex; align-items:center; justify-content:center; min-height:100vh; margin:0; padding:16px;">
    <main style="max-width:460px; background:#fff; border:1px solid rgba(15,17,21,0.1); border-radius:16px; padding:32px; text-align:center;">
      <h1 style="font-size:20px; margin:0 0 10px;">${title}</h1>
      <p style="font-size:14px; color:#525866; line-height:1.6; margin:0 0 24px;">${message}</p>
      <a href="${siteUrl}/blog" style="display:inline-block; background:#0f1115; color:#fff; text-decoration:none; padding:10px 20px; border-radius:9999px; font-size:13px; font-weight:600;">Return to Blog</a>
    </main>
  </body>
</html>`;
  return new Response(html, {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'text/html; charset=utf-8' },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const acceptJson = (req.headers.get('accept') || '').includes('application/json');
  const siteUrl = (Deno.env.get('PUBLIC_SITE_URL') || 'https://www.chanukyachintada.xyz').replace(
    /\/+$/,
    ''
  );
  const url = new URL(req.url);
  let rawToken = (url.searchParams.get('token') || '').trim();

  if (!rawToken && req.method === 'POST') {
    try {
      const body = (await req.json()) as { token?: string };
      rawToken = (body.token || '').trim();
    } catch {
      // ignore invalid JSON
    }
  }

  if (!rawToken) {
    return respond(
      acceptJson,
      false,
      'Invalid Link',
      'Missing confirmation token.',
      400,
      siteUrl
    );
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !serviceRoleKey) {
    return respond(
      acceptJson,
      false,
      'Configuration Error',
      'Server configuration is incomplete.',
      500,
      siteUrl
    );
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey);
  const tokenHash = await sha256Hex(rawToken);

  let { data: subscriber, error } = await supabase
    .from('subscribers')
    .select('id, email, name, status')
    .eq('confirm_token', tokenHash)
    .maybeSingle();

  if (error && /column .*name.* does not exist/i.test(error.message)) {
    const retry = await supabase
      .from('subscribers')
      .select('id, email, status')
      .eq('confirm_token', tokenHash)
      .maybeSingle();
    subscriber = retry.data
      ? { ...(retry.data as { id: string; email: string; status: string }), name: null }
      : null;
    error = retry.error;
  }

  if (error || !subscriber) {
    return respond(
      acceptJson,
      false,
      'Link Expired or Invalid',
      'This confirmation link is invalid or has already been used.',
      404,
      siteUrl
    );
  }

  const { error: updateErr } = await supabase
    .from('subscribers')
    .update({
      status: 'confirmed',
      confirm_token: null,
      confirmed_at: new Date().toISOString(),
    })
    .eq('id', subscriber.id);

  if (updateErr) {
    return respond(
      acceptJson,
      false,
      'Could Not Confirm',
      'Something went wrong while confirming your subscription. Please try again.',
      500,
      siteUrl
    );
  }

  // Best-effort in-app CMS notification (does not fail confirmation if table isn't migrated yet)
  try {
    const subRecord = subscriber as { id: string; email?: string; name?: string | null };
    const displayName = subRecord.name?.trim() || subRecord.email || 'Subscriber';
    await supabase.from('notifications').insert({
      type: 'subscriber',
      title: `New confirmed subscriber: ${displayName}`,
      body: subRecord.email || 'Double opt-in confirmed.',
      link_path: 'blog',
      metadata: {
        subscriber_id: subRecord.id,
        email: subRecord.email ?? null,
      },
    });
  } catch {
    // non-blocking
  }

  return respond(
    acceptJson,
    true,
    'Subscription Confirmed',
    'You are now subscribed to new articles and security engineering notes from Chanukya Chintada.',
    200,
    siteUrl
  );
});
