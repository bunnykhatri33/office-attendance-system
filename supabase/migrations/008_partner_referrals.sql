-- Partner / Referral Commission System
-- Migration: 008_partner_referrals.sql

create table if not exists public.partners (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text not null,
  upi_id text not null,
  ref_code text unique not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.partner_commissions (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  plan_tier text not null,
  billing_cycle text not null default '1m',
  sale_amount_inr integer not null default 0,
  commission_amount_inr integer not null default 0,
  commission_type text not null default 'first' check (commission_type in ('first', 'recurring')),
  status text not null default 'pending' check (status in ('pending', 'paid')),
  payment_utr text,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_partner_commissions_partner on public.partner_commissions(partner_id, status);
create index if not exists idx_partner_commissions_tenant on public.partner_commissions(tenant_id);

alter table public.tenants
  add column if not exists referral_code text;

create index if not exists idx_tenants_referral_code
  on public.tenants(referral_code)
  where referral_code is not null;

alter table public.partners enable row level security;
alter table public.partner_commissions enable row level security;
