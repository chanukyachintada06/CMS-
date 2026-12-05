import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface SubmitMessageBody {
  channel?: string;
  source?: string;
  sender_name?: string | null;
  sender_email?: string;
  cc?: string | null;
  bcc?: string | null;
  subject?: string;
  body_html?: string | null;
  body_text?: string | null;
  attachment_paths?: string[] | null;
  turnstile_token?: string;
  honeypot?: string;
}

function normalizeChannel(rawChannel?: string, rawSource?: string): 'mail' | 'contact_form' | null {
  const value = (rawSource || rawChannel || '').trim().toLowerCase();
  if (value === 'mail' || value === 'gmail_composer' || value === 'in_site_mail') {
    return 'mail';
  }
  if (value === 'contact_form' || value === 'contact') {
    return 'contact_form';
  }
  return null;
}

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const payload = (await req.json()) as SubmitMessageBody;

    // Silent honeypot drop
    if (payload.honeypot && payload.honeypot.trim().length > 0) {
      return jsonResponse({ ok: true });
    }

    const channel = normalizeChannel(payload.channel, payload.source);
    const senderEmail = (payload.sender_email || '').trim();
    const subject = (payload.subject || '').trim();

    if (!channel) {
      return jsonResponse({ error: 'Invalid message channel or source' }, 400);
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderEmail)) {
      return jsonResponse({ error: 'Valid sender email is required' }, 400);
    }

    if (!subject) {
      return jsonResponse({ error: 'Subject is required' }, 400);
    }

    const bodyText = payload.body_text?.trim() || null;
    const bodyHtml = payload.body_html?.trim() || null;
    if (!bodyText && !bodyHtml) {
      return jsonResponse({ error: 'Message body cannot be empty' }, 400);
    }

    // Verify Cloudflare Turnstile token when TURNSTILE_SECRET_KEY is configured
    const turnstileSecret = Deno.env.get('TURNSTILE_SECRET_KEY');
    if (turnstileSecret) {
      const token = (payload.turnstile_token || '').trim();
      if (!token) {
        return jsonResponse({ error: 'Turnstile verification token missing' }, 403);
      }

      const formData = new URLSearchParams();
      formData.append('secret', turnstileSecret);
      formData.append('response', token);

      const verifyRes = await fetch(
        'https://challenges.cloudflare.com/turnstile/v0/siteverify',
        {
          method: 'POST',
          body: formData,
        }
      );
      const verifyJson = (await verifyRes.json()) as { success?: boolean };
      if (!verifyJson.success) {
        return jsonResponse({ error: 'Turnstile verification failed' }, 403);
      }
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: 'Supabase Edge Function env missing' }, 500);
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);
    const baseRow: Record<string, unknown> = {
      channel,
      sender_name: payload.sender_name?.trim() || null,
      sender_email: senderEmail,
      subject,
      body_html: bodyHtml,
      body_text: bodyText,
      attachment_paths: Array.isArray(payload.attachment_paths)
        ? payload.attachment_paths.filter((p) => typeof p === 'string' && p.startsWith('attachments/'))
        : [],
    };

    const ccVal = payload.cc?.trim() || null;
    const bccVal = payload.bcc?.trim() || null;
    if (ccVal) baseRow.cc = ccVal;
    if (bccVal) baseRow.bcc = bccVal;

    let { error: insertError } = await supabaseAdmin.from('messages').insert(baseRow);

    // Compatibility fallback if the table uses cc_emails / bcc_emails instead of cc / bcc
    if (insertError && (ccVal || bccVal) && /column .* does not exist/i.test(insertError.message)) {
      delete baseRow.cc;
      delete baseRow.bcc;
      if (ccVal) baseRow.cc_emails = ccVal;
      if (bccVal) baseRow.bcc_emails = bccVal;
      ({ error: insertError } = await supabaseAdmin.from('messages').insert(baseRow));
    }

    if (insertError) {
      return jsonResponse({ error: insertError.message }, 400);
    }

    return jsonResponse({ ok: true });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Unexpected server error' },
      500
    );
  }
});
