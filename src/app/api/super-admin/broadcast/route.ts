import { NextResponse } from 'next/server';
import { normalizeIndianPhone } from '@/lib/attendance-engine';
import { getSupabaseAdminConfig, supabaseAdminRest } from '@/lib/supabase/admin';
import { isSuperAdminRequestAuthenticated } from '@/lib/super-admin';

export const dynamic = 'force-dynamic';

interface BroadcastTenantRow {
  id: string;
  slug: string;
  company_name: string;
  plan_tier?: string;
  contact_phone?: string | null;
  plan_expires_at?: string | null;
  is_active?: boolean | null;
}

function renderTemplate(
  template: string,
  row: {
    companyName: string;
    planTier: string;
    expiryDate: string;
    portalUrl: string;
  }
): string {
  return template
    .replace(/\{companyName\}/gi, row.companyName)
    .replace(/\{planTier\}/gi, row.planTier.toUpperCase())
    .replace(/\{expiryDate\}/gi, row.expiryDate)
    .replace(/\{portalUrl\}/gi, row.portalUrl);
}

export async function POST(request: Request) {
  if (!(await isSuperAdminRequestAuthenticated())) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  const cfg = getSupabaseAdminConfig();
  if (!cfg.configured) {
    return NextResponse.json(
      { ok: false, error: 'Supabase admin is not configured.' },
      { status: 503 }
    );
  }

  const body = (await request.json().catch(() => null)) as {
    audience?: 'all' | 'free' | 'paid' | 'expiring';
    message?: string;
    mode?: 'wa_links' | 'openwa';
    originUrl?: string;
  } | null;

  const audience = body?.audience || 'all';
  const messageTemplate = String(body?.message || '').trim();
  const mode = body?.mode === 'openwa' ? 'openwa' : 'wa_links';
  const originUrl = String(body?.originUrl || '').replace(/\/+$/, '');

  if (!messageTemplate) {
    return NextResponse.json(
      { ok: false, error: 'Message text is required.' },
      { status: 400 }
    );
  }

  const res = await supabaseAdminRest<BroadcastTenantRow[]>(
    '/tenants?select=id,slug,company_name,plan_tier,contact_phone,plan_expires_at,is_active&order=created_at.desc'
  );
  if (!res.ok || !Array.isArray(res.data)) {
    return NextResponse.json(
      { ok: false, error: res.error || 'Failed to load tenant recipients.' },
      { status: 500 }
    );
  }

  const nowMs = Date.now();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

  const filtered = res.data.filter((row) => {
    const tier = String(row.plan_tier || 'free').toLowerCase();
    const phone = normalizeIndianPhone(row.contact_phone);
    if (!phone) return false;
    if (audience === 'free') return tier === 'free';
    if (audience === 'paid') return tier !== 'free';
    if (audience === 'expiring') {
      if (tier === 'free' || !row.plan_expires_at) return false;
      const expMs = Date.parse(row.plan_expires_at);
      return Number.isFinite(expMs) && expMs - nowMs <= sevenDaysMs;
    }
    return true;
  });

  const baseUrl = String(
    process.env.WHATSAPP_OTP_BASE_URL ||
      process.env.OPENWA_OTP_URL ||
      process.env.OPENWA_BASE_URL ||
      'https://openwa-otp-ccdj.onrender.com'
  )
    .trim()
    .replace(/\/+$/, '');
  const apiKey = String(
    process.env.WHATSAPP_OTP_API_KEY ||
      process.env.OPENWA_OTP_API_KEY ||
      process.env.OPENWA_API_KEY ||
      ''
  ).trim();
  const sendMsgPath = String(
    process.env.OPENWA_MESSAGE_PATH || '/api/v1/send-message'
  ).trim();

  let sentCount = 0;
  const recipients = await Promise.all(
    filtered.map(async (row) => {
      const phone = normalizeIndianPhone(row.contact_phone);
      const expiryDate = row.plan_expires_at
        ? new Date(row.plan_expires_at).toLocaleDateString('en-IN', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          })
        : 'N/A';
      const portalUrl = originUrl ? `${originUrl}/c/${row.slug}` : `/c/${row.slug}`;
      const text = renderTemplate(messageTemplate, {
        companyName: row.company_name,
        planTier: String(row.plan_tier || 'free'),
        expiryDate,
        portalUrl,
      });
      const waLink = `https://wa.me/${encodeURIComponent(phone)}?text=${encodeURIComponent(text)}`;

      let gatewayStatus: 'ready' | 'sent' | 'unsupported' = 'ready';
      if (mode === 'openwa' && apiKey) {
        try {
          const r = await fetch(`${baseUrl}${sendMsgPath.startsWith('/') ? '' : '/'}${sendMsgPath}`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-api-key': apiKey,
            },
            body: JSON.stringify({
              phone: phone.length >= 10 ? phone.slice(-10) : phone,
              message: text,
            }),
          });
          if (r.ok) {
            gatewayStatus = 'sent';
            sentCount += 1;
          } else {
            gatewayStatus = 'unsupported';
          }
        } catch {
          gatewayStatus = 'unsupported';
        }
      }

      return {
        tenantId: row.id,
        slug: row.slug,
        companyName: row.company_name,
        planTier: String(row.plan_tier || 'free').toLowerCase(),
        phone,
        message: text,
        waLink,
        gatewayStatus,
      };
    })
  );

  await supabaseAdminRest('/super_admin_broadcasts', {
    method: 'POST',
    body: JSON.stringify({
      audience_filter: audience,
      message_template: messageTemplate,
      delivery_mode: mode,
      recipient_count: recipients.length,
      sent_count: sentCount,
    }),
  }).catch(() => null);

  return NextResponse.json({
    ok: true,
    audience,
    mode,
    recipientCount: recipients.length,
    sentCount,
    recipients,
  });
}
