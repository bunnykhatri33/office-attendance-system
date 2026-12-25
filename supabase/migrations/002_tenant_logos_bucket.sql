-- Supabase Storage bucket & RLS policies for tenant logos
-- Migration: 002_tenant_logos_bucket.sql

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'tenant-logos',
  'tenant-logos',
  true,
  2097152,
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
set
  public = true,
  file_size_limit = 2097152,
  allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp'];

-- Allow public read access to tenant logos
create policy "tenant_logos_public_read"
on storage.objects for select
using (bucket_id = 'tenant-logos');
