-- Sponsor Ads & Impression/Click Tracking for Free-tier Tenants
-- Migration: 003_sponsor_ads.sql

create table if not exists public.sponsor_ads (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  image_url text,
  cta_label text not null default 'Learn More',
  outbound_url text not null,
  badge_label text not null default 'Sponsored',
  is_active boolean not null default true,
  priority integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.ad_events (
  id uuid primary key default gen_random_uuid(),
  ad_id text not null,
  tenant_slug text not null,
  plan_tier text not null default 'free',
  event_type text not null check (event_type in ('impression', 'click')),
  created_at timestamptz not null default now()
);

create index if not exists idx_ad_events_tenant_type on public.ad_events(tenant_slug, event_type, created_at desc);

alter table public.sponsor_ads enable row level security;
alter table public.ad_events enable row level security;

create policy "sponsor_ads_public_read"
on public.sponsor_ads for select
using (is_active = true);
