import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

function generateRandomToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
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

  try {
    let body: {
      name?: string;
      email?: string;
      turnstile_token?: string;
      accepted_privacy?: boolean;
      accepted_terms?: boolean;
      accepted_email_policy?: boolean;
      consent_version?: string;
    };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return jsonResponse(
        { ok: false, code: 'INVALID_JSON', error: 'Invalid JSON request body.' },
        400
      );
    }

    const name = (body.name || '').trim().replace(/\s+/g, ' ');
    const email = (body.email || '').trim().toLowerCase();
    const turnstileToken = (body.turnstile_token || '').trim();
    const acceptedPrivacy = body.accepted_privacy === true;
    const acceptedTerms = body.accepted_terms === true;
    const acceptedEmailPolicy = body.accepted_email_policy === true;
    const consentVersion = (body.consent_version || 'v1.0').trim().slice(0, 32) || 'v1.0';

    if (!name || name.length > 120) {
      return jsonResponse(
        { ok: false, code: 'INVALID_NAME', error: 'Please provide your name (max 120 characters).' },
        400
      );
    }

    if (!email || !EMAIL_RE.test(email) || email.length > 254) {
      return jsonResponse(
        { ok: false, code: 'INVALID_EMAIL', error: 'Please provide a valid email address.' },
        400
      );
    }

    if (!acceptedPrivacy || !acceptedTerms || !acceptedEmailPolicy) {
      return jsonResponse(
        {
          ok: false,
          code: 'CONSENT_REQUIRED',
          error:
            'Please accept the Data Privacy Policy, Terms and Conditions, and Email Notifications Policy before subscribing.',
        },
        400
      );
    }

    // Verify Cloudflare Turnstile token when secret is configured
    const turnstileSecret = Deno.env.get('TURNSTILE_SECRET_KEY');
    if (turnstileSecret) {
      if (!turnstileToken) {
        return jsonResponse(
          {
            ok: false,
            code: 'TURNSTILE_MISSING',
            error: 'Please complete the human verification challenge.',
          },
          400
        );
      }
      const formData = new FormData();
      formData.append('secret', turnstileSecret);
      formData.append('response', turnstileToken);
      const verifyRes = await fetch(
        'https://challenges.cloudflare.com/turnstile/v0/siteverify',
        { method: 'POST', body: formData }
      );
      const verifyJson = (await verifyRes.json()) as {
        success?: boolean;
        'error-codes'?: string[];
      };
      if (!verifyJson.success) {
        console.error('[subscribe] Turnstile verification failed:', verifyJson['error-codes']);
        return jsonResponse(
          {
            ok: false,
            code: 'TURNSTILE_FAILED',
            error: 'Verification challenge failed. Please refresh and try again.',
          },
          400
        );
      }
    }

    const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const resendApiKey = Deno.env.get('RESEND_API_KEY') ?? '';
    const fromEmail =
      Deno.env.get('RESEND_FROM_EMAIL') ||
      'Chanukya Chintada <newsletter@mail.chanukyachintada.xyz>';
    const siteUrl = (Deno.env.get('PUBLIC_SITE_URL') || 'https://www.chanukyachintada.xyz').replace(
      /\/+$/,
      ''
    );

    if (!supabaseUrl || !serviceRoleKey) {
      console.error('[subscribe] Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.');
      return jsonResponse(
        { ok: false, code: 'MISSING_SERVER_CONFIG', error: 'Server configuration is incomplete.' },
        500
      );
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey);

    const { data: existing, error: selectErr } = await supabase
      .from('subscribers')
      .select('id, status')
      .eq('email', email)
      .maybeSingle();

    if (selectErr) {
      console.error('[subscribe] DB select error:', selectErr.message);
      return jsonResponse(
        { ok: false, code: 'DB_ERROR', error: 'Could not verify subscription status right now.' },
        500
      );
    }

    if (existing?.status === 'confirmed') {
      return jsonResponse({
        ok: true,
        code: 'ALREADY_SUBSCRIBED',
        message: 'This email is already subscribed to updates.',
      });
    }

    const rawConfirmToken = generateRandomToken();
    const rawUnsubscribeToken = generateRandomToken();
    const confirmTokenHash = await sha256Hex(rawConfirmToken);
    const unsubscribeTokenHash = await sha256Hex(rawUnsubscribeToken);
    const nowIso = new Date().toISOString();

    const { error: upsertErr } = await supabase.from('subscribers').upsert(
      {
        name,
        email,
        status: 'pending',
        confirm_token: confirmTokenHash,
        unsubscribe_token: unsubscribeTokenHash,
        accepted_privacy_at: nowIso,
        accepted_terms_at: nowIso,
        accepted_email_policy_at: nowIso,
        consent_version: consentVersion,
        confirmed_at: null,
        unsubscribed_at: null,
      },
      { onConflict: 'email' }
    );

    if (upsertErr) {
      console.error('[subscribe] DB upsert error:', upsertErr.message);
      return jsonResponse(
        { ok: false, code: 'DB_ERROR', error: 'Could not save subscription right now.' },
        500
      );
    }

    if (!resendApiKey) {
      console.error('[subscribe] RESEND_API_KEY secret is not configured.');
      return jsonResponse(
        {
          ok: false,
          code: 'RESEND_NOT_CONFIGURED',
          error: 'Email delivery is temporarily unavailable.',
        },
        503
      );
    }

    const confirmUrl = `${supabaseUrl}/functions/v1/confirm-subscription?token=${encodeURIComponent(
      rawConfirmToken
    )}`;
    const unsubscribeUrl = `${supabaseUrl}/functions/v1/unsubscribe?token=${encodeURIComponent(
      rawUnsubscribeToken
    )}`;
    const policyUrl = `${siteUrl}/email-notifications-policy`;

    const emailRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [email],
        subject: 'Confirm your subscription — Chanukya Chintada',
        html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 560px; margin: 0 auto; color: #0f1115; line-height: 1.6;">
            <h2 style="font-size: 20px; margin-bottom: 12px;">Confirm your subscription</h2>
            <p>Hi ${escapeHtml(name)},</p>
            <p>Thanks for subscribing to new articles and security engineering notes from <strong>Chanukya Chintada</strong>.</p>
            <p style="margin: 24px 0;">
              <a href="${confirmUrl}" style="display: inline-block; background: #0f1115; color: #ffffff; text-decoration: none; padding: 12px 22px; border-radius: 9999px; font-weight: 600; font-size: 14px;">
                Confirm Subscription
              </a>
            </p>
            <p style="font-size: 12px; color: #525866;">
              If you didn&apos;t request this, you can safely ignore this email or
              <a href="${unsubscribeUrl}" style="color: #2563eb;">unsubscribe</a>.
              Read our <a href="${policyUrl}" style="color: #2563eb;">Email Notifications Policy</a>.
            </p>
            <p style="font-size: 12px; color: #9ca3af; margin-top: 24px;">
              ${escapeHtml(siteUrl)}
            </p>
          </div>
        `,
        headers: {
          'List-Unsubscribe': `<${unsubscribeUrl}>`,
        },
      }),
    });

    if (!emailRes.ok) {
      const errText = await emailRes.text().catch(() => '');
      console.error('[subscribe] Resend API error:', emailRes.status, errText);
      return jsonResponse(
        {
          ok: false,
          code: 'RESEND_ERROR',
          error: 'Failed to send confirmation email. Please try again later.',
        },
        502
      );
    }

    return jsonResponse({
      ok: true,
      code: 'CONFIRMATION_SENT',
      message: 'Check your inbox to confirm your subscription.',
    });
  } catch (err) {
    console.error('[subscribe] Unhandled error:', err);
    return jsonResponse(
      { ok: false, code: 'INTERNAL_ERROR', error: 'Unexpected error while subscribing.' },
      500
    );
  }
});
