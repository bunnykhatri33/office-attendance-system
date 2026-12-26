-- Payment Verification Gate & Super-Admin Approval
-- Migration: 007_payment_verification_gate.sql

alter table public.tenants
  add column if not exists payment_status text not null default 'verified',
  add column if not exists entitlements_enabled boolean not null default true,
  add column if not exists payment_utr text,
  add column if not exists payment_cycle text,
  add column if not exists payment_amount_inr integer,
  add column if not exists payment_confirmed boolean not null default false;

alter table public.tenants
  drop constraint if exists tenants_payment_status_check;

alter table public.tenants
  add constraint tenants_payment_status_check
  check (payment_status in ('pending_verification', 'verified', 'rejected'));
