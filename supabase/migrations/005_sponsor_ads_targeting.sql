-- Optional per-tenant targeting on sponsor_ads
-- Migration: 005_sponsor_ads_targeting.sql

alter table public.sponsor_ads
  add column if not exists target_tenant_slug text;
