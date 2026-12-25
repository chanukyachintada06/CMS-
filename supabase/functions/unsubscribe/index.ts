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

async function signUnsubscribeId(subscriberId: string, secret: string): Promise<string> {
  const keyData = new TextEncoder().encode(`unsubscribe-v1:${secret}`);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyData,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign(
    'HMAC',
    cryptoKey,
    new TextEncoder().encode(subscriberId)
  );
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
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
  let uid = (url.searchParams.get('uid') || '').trim();
  let sig = (url.searchParams.get('sig') || '').trim().toLowerCase();

  if (!rawToken && (!uid || !sig) && req.method === 'POST') {
    try {
      const body = (await req.json()) as { token?: string; uid?: string; sig?: string };
      rawToken = (body.token || '').trim();
      uid = (body.uid || '').trim();
      sig = (body.sig || '').trim().toLowerCase();
    } catch {
      // ignore invalid JSON / empty one-click POST body
    }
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
  let subscriberId: string | null = null;

  if (uid && sig) {
    const hmacSecret = Deno.env.get('UNSUBSCRIBE_SECRET') || serviceRoleKey;
    const expectedSig = await signUnsubscribeId(uid, hmacSecret);
    if (!timingSafeEqualHex(sig, expectedSig)) {
      return respond(
        acceptJson,
        false,
        'Invalid Link',
        'This unsubscribe signature is invalid.',
        403,
        siteUrl
      );
    }
    const { data: subById, error } = await supabase
      .from('subscribers')
      .select('id')
      .eq('id', uid)
      .maybeSingle();
    if (error || !subById) {
      return respond(
        acceptJson,
        false,
        'Link Not Found',
        'This unsubscribe link is invalid or has already been processed.',
        404,
        siteUrl
      );
    }
    subscriberId = String(subById.id);
  } else if (rawToken) {
    const tokenHash = await sha256Hex(rawToken);
    const { data: subscriber, error } = await supabase
      .from('subscribers')
      .select('id')
      .eq('unsubscribe_token', tokenHash)
      .maybeSingle();
    if (error || !subscriber) {
      return respond(
        acceptJson,
        false,
        'Link Not Found',
        'This unsubscribe link is invalid or has already been processed.',
        404,
        siteUrl
      );
    }
    subscriberId = String(subscriber.id);
  } else {
    return respond(
      acceptJson,
      false,
      'Invalid Link',
      'Missing unsubscribe token.',
      400,
      siteUrl
    );
  }

  const { error: updateErr } = await supabase
    .from('subscribers')
    .update({
      status: 'unsubscribed',
      confirm_token: null,
      unsubscribed_at: new Date().toISOString(),
    })
    .eq('id', subscriberId);

  if (updateErr) {
    return respond(
      acceptJson,
      false,
      'Could Not Unsubscribe',
      'Something went wrong while updating your preferences. Please try again.',
      500,
      siteUrl
    );
  }

  return respond(
    acceptJson,
    true,
    'Unsubscribed',
    'You have been removed from future blog updates.',
    200,
    siteUrl
  );
});
