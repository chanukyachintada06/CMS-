import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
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

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return jsonResponse(
      { ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' },
      405
    );
  }

  const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const resendApiKey = Deno.env.get('RESEND_API_KEY') ?? '';
  const fromEmail =
    Deno.env.get('RESEND_FROM_EMAIL') ||
    'Chanukya Chintada <newsletter@mail.chanukyachintada.xyz>';
  const siteUrl = (Deno.env.get('PUBLIC_SITE_URL') || 'https://www.chanukyachintada.xyz').replace(
    /\/+$/,
    ''
  );
  const hmacSecret = Deno.env.get('UNSUBSCRIBE_SECRET') || serviceRoleKey;

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(
      { ok: false, code: 'MISSING_SERVER_CONFIG', error: 'Server configuration is incomplete.' },
      500
    );
  }

  // Strictly require a verified authenticated admin JWT
  const authHeader = req.headers.get('authorization') || '';
  const token = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  if (!token) {
    return jsonResponse(
      { ok: false, code: 'UNAUTHORIZED', error: 'Authentication required.' },
      401
    );
  }

  const authClient = createClient(supabaseUrl, anonKey || serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const {
    data: { user },
    error: authError,
  } = await authClient.auth.getUser(token);

  if (authError || !user) {
    return jsonResponse(
      { ok: false, code: 'UNAUTHORIZED', error: 'Invalid or expired session token.' },
      401
    );
  }

  if (!resendApiKey) {
    return jsonResponse(
      {
        ok: false,
        code: 'RESEND_NOT_CONFIGURED',
        error: 'RESEND_API_KEY secret is not configured.',
      },
      503
    );
  }

  let body: { post_id?: string };
  try {
    body = (await req.json()) as { post_id?: string };
  } catch {
    return jsonResponse(
      { ok: false, code: 'INVALID_JSON', error: 'Invalid JSON request body.' },
      400
    );
  }

  const postId = (body.post_id || '').trim();
  if (!postId) {
    return jsonResponse(
      { ok: false, code: 'MISSING_POST_ID', error: 'post_id is required.' },
      400
    );
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: post, error: postErr } = await admin
    .from('blog_posts')
    .select('id, title, slug, excerpt, status, is_published, is_hidden')
    .eq('id', postId)
    .maybeSingle();

  if (postErr || !post) {
    return jsonResponse(
      { ok: false, code: 'POST_NOT_FOUND', error: 'Blog post not found.' },
      404
    );
  }

  const isLive = (post.status === 'published' || post.is_published === true) && !post.is_hidden;
  if (!isLive) {
    return jsonResponse(
      {
        ok: false,
        code: 'POST_NOT_PUBLISHED',
        error: 'Broadcast skipped: post must be published and publicly visible.',
      },
      400
    );
  }

  const { data: subscribers, error: subErr } = await admin
    .from('subscribers')
    .select('id, email, name')
    .eq('status', 'confirmed');

  if (subErr) {
    // Backwards-compatibility fallback if `name` column migration hasn't run yet
    if (/column .*name.* does not exist/i.test(subErr.message)) {
      const retry = await admin
        .from('subscribers')
        .select('id, email')
        .eq('status', 'confirmed');
      if (retry.error) {
        return jsonResponse(
          { ok: false, code: 'DB_ERROR', error: 'Failed to load subscribers.' },
          500
        );
      }
      return await sendBroadcastEmails({
        admin,
        subscribers: (retry.data || []).map((s) => ({
          id: String(s.id),
          email: String(s.email),
          name: null,
        })),
        post: post as { id: string; title: string; slug: string; excerpt?: string | null },
        resendApiKey,
        fromEmail,
        siteUrl,
        supabaseUrl,
        hmacSecret,
        actorEmail: user.email || 'admin',
      });
    }
    return jsonResponse(
      { ok: false, code: 'DB_ERROR', error: 'Failed to load confirmed subscribers.' },
      500
    );
  }

  return await sendBroadcastEmails({
    admin,
    subscribers: (subscribers || []).map((s) => ({
      id: String(s.id),
      email: String(s.email),
      name: (s as { name?: string | null }).name ?? null,
    })),
    post: post as { id: string; title: string; slug: string; excerpt?: string | null },
    resendApiKey,
    fromEmail,
    siteUrl,
    supabaseUrl,
    hmacSecret,
    actorEmail: user.email || 'admin',
  });
});

async function sendBroadcastEmails(params: {
  admin: ReturnType<typeof createClient>;
  subscribers: Array<{ id: string; email: string; name?: string | null }>;
  post: { id: string; title: string; slug: string; excerpt?: string | null };
  resendApiKey: string;
  fromEmail: string;
  siteUrl: string;
  supabaseUrl: string;
  hmacSecret: string;
  actorEmail: string;
}) {
  const {
    admin,
    subscribers,
    post,
    resendApiKey,
    fromEmail,
    siteUrl,
    supabaseUrl,
    hmacSecret,
    actorEmail,
  } = params;

  if (subscribers.length === 0) {
    return jsonResponse({
      ok: true,
      sent: 0,
      failed: 0,
      total: 0,
      message: 'No confirmed subscribers to notify.',
    });
  }

  const postUrl = `${siteUrl}/blog/${encodeURIComponent(post.slug)}`;
  const safeTitle = escapeHtml(post.title);
  const safeExcerpt = escapeHtml(
    (post.excerpt || '').trim() ||
      'A new technical write-up is now live on Chanukya Chintada’s blog.'
  );
  const policyUrl = `${siteUrl}/email-notifications-policy`;

  let sent = 0;
  let failed = 0;

  for (const sub of subscribers) {
    try {
      const sig = await signUnsubscribeId(sub.id, hmacSecret);
      const unsubscribeUrl = `${supabaseUrl}/functions/v1/unsubscribe?uid=${encodeURIComponent(
        sub.id
      )}&sig=${encodeURIComponent(sig)}`;
      const greeting = sub.name?.trim()
        ? `Hi ${escapeHtml(sub.name.trim())},`
        : 'Hi there,';

      const emailRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [sub.email],
          subject: `New Post: ${post.title}`,
          html: `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 580px; margin: 0 auto; color: #0f1115; line-height: 1.6;">
              <p style="font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em; color: #2563eb; margin: 0 0 8px;">New Article Published</p>
              <h1 style="font-size: 22px; margin: 0 0 12px; line-height: 1.3;">${safeTitle}</h1>
              <p style="font-size: 14px; color: #374151; margin: 0 0 12px;">${greeting}</p>
              <p style="font-size: 14px; color: #374151; margin: 0 0 24px;">${safeExcerpt}</p>
              <p style="margin: 24px 0;">
                <a href="${postUrl}" style="display: inline-block; background: #0f1115; color: #ffffff; text-decoration: none; padding: 12px 22px; border-radius: 9999px; font-weight: 600; font-size: 14px;">
                  Read Full Article
                </a>
              </p>
              <hr style="border: 0; border-top: 1px solid #e5e7eb; margin: 28px 0 16px;" />
              <p style="font-size: 12px; color: #6b7280; margin: 0;">
                You received this email because you confirmed your subscription at ${escapeHtml(siteUrl)}.
                <a href="${unsubscribeUrl}" style="color: #2563eb;">Unsubscribe in one click</a> ·
                <a href="${policyUrl}" style="color: #6b7280;">Email Notifications Policy</a>
              </p>
            </div>
          `,
          headers: {
            'List-Unsubscribe': `<${unsubscribeUrl}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
          },
        }),
      });

      if (emailRes.ok) {
        sent += 1;
      } else {
        failed += 1;
        const errText = await emailRes.text().catch(() => '');
        console.error('[notify-subscribers] Resend error for', sub.id, emailRes.status, errText);
      }
    } catch (err) {
      failed += 1;
      console.error('[notify-subscribers] Send failed for', sub.id, err);
    }
  }

  // Best-effort audit log entry
  try {
    await admin.from('admin_audit_logs').insert({
      admin_email: actorEmail,
      action: 'blog_broadcast_sent',
      target_table: 'subscribers',
      details: `Broadcast "${post.title}" (${post.slug}): sent=${sent}, failed=${failed}, total=${subscribers.length}`,
    });
  } catch {
    // non-blocking
  }

  return jsonResponse({
    ok: sent > 0 || failed === 0,
    sent,
    failed,
    total: subscribers.length,
    message:
      failed > 0
        ? `Sent ${sent} of ${subscribers.length} alerts (${failed} failed).`
        : `Sent email alert to ${sent} confirmed subscriber${sent === 1 ? '' : 's'}.`,
  });
}
