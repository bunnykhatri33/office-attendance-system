-- Ad Monetization Modes: Sponsor, Affiliate & House Ads
-- Migration: 006_ad_monetization_modes.sql

alter table public.sponsor_ads
  add column if not exists ad_type text not null default 'sponsor';

alter table public.sponsor_ads
  drop constraint if exists sponsor_ads_ad_type_check;

alter table public.sponsor_ads
  add constraint sponsor_ads_ad_type_check
  check (ad_type in ('sponsor', 'affiliate', 'house'));

alter table public.ad_events
  add column if not exists ad_type text not null default 'house';
