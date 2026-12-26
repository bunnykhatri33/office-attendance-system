-- B2B SaaS: Mandatory Contact Phone, Plan Expiry, Pro Tier, Ad Caps & Super-Admin Broadcasts
-- Migration: 004_saas_super_admin_plans.sql

-- 1. Extend tenants table
alter table public.tenants
  add column if not exists contact_phone text,
  add column if not exists plan_expires_at timestamptz,
  add column if not exists is_active boolean not null default true,
  add column if not exists ad_max_slots integer not null default 1,
  add column if not exists ad_cpm_inr numeric(10, 2) not null default 120,
  add column if not exists ad_cpc_inr numeric(10, 2) not null default 8;

-- Allow 'pro' alongside 'free', 'silver', 'gold', 'diamond'
alter table public.tenants
  drop constraint if exists tenants_plan_tier_check;

alter table public.tenants
  add constraint tenants_plan_tier_check
  check (plan_tier in ('free', 'silver', 'gold', 'diamond', 'pro'));

-- 2. Super-Admin Broadcast Logs (service-role only)
create table if not exists public.super_admin_broadcasts (
  id uuid primary key default gen_random_uuid(),
  audience_filter text not null default 'all',
  message_template text not null,
  delivery_mode text not null default 'wa_links',
  recipient_count integer not null default 0,
  sent_count integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.super_admin_broadcasts enable row level security;
