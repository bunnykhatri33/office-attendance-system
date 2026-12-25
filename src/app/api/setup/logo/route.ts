import { NextResponse } from 'next/server';
import { getSupabaseAdminConfig } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const ALLOWED_MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

function sanitizeSlug(raw: string): string {
  const clean = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return clean || `tenant-${Date.now()}`;
}

export async function POST(request: Request) {
  try {
    const cfg = getSupabaseAdminConfig();
    if (!cfg.configured) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Supabase Storage is not configured. You can paste a Logo URL or leave it blank.',
        },
        { status: 503 }
      );
    }

    const formData = await request.formData();
    const file = formData.get('file');
    const slugRaw = String(formData.get('slug') || '');
    const slug = sanitizeSlug(slugRaw);

    if (!(file instanceof File)) {
      return NextResponse.json({ ok: false, error: 'No logo file provided.' }, { status: 400 });
    }

    const ext = ALLOWED_MIME_TO_EXT[file.type];
    if (!ext) {
      return NextResponse.json(
        { ok: false, error: 'Invalid file type. Please upload a PNG, JPG, or WebP image.' },
        { status: 400 }
      );
    }

    if (file.size > MAX_LOGO_BYTES) {
      return NextResponse.json(
        { ok: false, error: 'Logo file exceeds 2MB limit. Please choose a smaller image.' },
        { status: 400 }
      );
    }

    const objectPath = `tenants/${slug}/logo.${ext}`;
    const bytes = await file.arrayBuffer();

    const uploadToBucket = () =>
      fetch(`${cfg.url}/storage/v1/object/tenant-logos/${objectPath}`, {
        method: 'POST',
        headers: {
          apikey: cfg.serviceRoleKey,
          Authorization: `Bearer ${cfg.serviceRoleKey}`,
          'Content-Type': file.type,
          'x-upsert': 'true',
        },
        body: bytes,
      });

    let res = await uploadToBucket();

    // Auto-create public bucket if missing
    if (!res.ok && res.status === 404) {
      await fetch(`${cfg.url}/storage/v1/bucket`, {
        method: 'POST',
        headers: {
          apikey: cfg.serviceRoleKey,
          Authorization: `Bearer ${cfg.serviceRoleKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          id: 'tenant-logos',
          name: 'tenant-logos',
          public: true,
          file_size_limit: MAX_LOGO_BYTES,
          allowed_mime_types: ['image/png', 'image/jpeg', 'image/webp'],
        }),
      }).catch(() => null);
      res = await uploadToBucket();
    }

    if (!res.ok) {
      const errBody = (await res.json().catch(() => null)) as {
        message?: string;
        error?: string;
      } | null;
      return NextResponse.json(
        {
          ok: false,
          error:
            errBody?.message ||
            errBody?.error ||
            `Logo upload failed (${res.status}). You can still paste a Logo URL or leave it blank.`,
        },
        { status: res.status >= 500 ? 502 : res.status }
      );
    }

    const publicUrl = `${cfg.url}/storage/v1/object/public/tenant-logos/${objectPath}`;
    return NextResponse.json({
      ok: true,
      publicUrl,
      path: objectPath,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Logo upload failed.' },
      { status: 500 }
    );
  }
}
