-- B2B SaaS Multi-Tenant Schema with Row-Level Security (RLS)
-- Migration: 001_b2b_saas_schema.sql

create extension if not exists "pgcrypto";

-- 1. Tenants
create table if not exists public.tenants (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  company_name text not null,
  logo_url text,
  address text,
  signatory_name text,
  plan_tier text not null default 'free'
    check (plan_tier in ('free', 'silver', 'gold', 'diamond')),
  created_at timestamptz not null default now()
);

-- 2. Tenant Members (maps Supabase auth.users -> tenant + role)
create table if not exists public.tenant_members (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null,
  role text not null default 'staff'
    check (lower(role) in ('staff', 'coordinator', 'manager', 'senior manager', 'owner', 'super admin')),
  created_at timestamptz not null default now(),
  unique (tenant_id, user_id)
);

create index if not exists idx_tenant_members_user on public.tenant_members(user_id);
create index if not exists idx_tenant_members_tenant on public.tenant_members(tenant_id);

-- RLS Helper Functions
create or replace function public.is_tenant_member(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.tenant_members tm
    where tm.tenant_id = p_tenant_id
      and tm.user_id = auth.uid()
  );
$$;

create or replace function public.is_tenant_admin(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.tenant_members tm
    where tm.tenant_id = p_tenant_id
      and tm.user_id = auth.uid()
      and tm.role in ('Coordinator', 'Manager', 'Senior Manager', 'Owner', 'Super Admin')
  );
$$;

-- 3. Branches (per-tenant geofence & office locations)
create table if not exists public.branches (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  address text,
  lat double precision,
  lng double precision,
  allowed_radius_meters integer not null default 150,
  polygon_points jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_branches_tenant on public.branches(tenant_id);

-- 4. Staff
create table if not exists public.staff (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  login_id text not null,
  display_id text not null,
  emp_code text not null,
  name text not null,
  email text,
  phone text,
  role text not null default 'Staff',
  department text,
  monthly_salary numeric(12, 2) not null default 0,
  shift_start text not null default '09:30',
  shift_end text not null default '18:30',
  week_off_day text not null default 'Sunday',
  join_date date not null default current_date,
  dob date,
  anniversary_date date,
  password_hash text,
  salt text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (tenant_id, login_id),
  unique (tenant_id, emp_code)
);

create index if not exists idx_staff_tenant on public.staff(tenant_id);

-- 5. Attendance Logs
create table if not exists public.attendance_logs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  staff_id uuid references public.staff(id) on delete cascade,
  emp_id text not null,
  date date not null,
  check_in text,
  check_out text,
  status text not null,
  off_units numeric(4, 2) not null default 0,
  lat double precision,
  lng double precision,
  accuracy_m double precision,
  distance_meters numeric(10, 2),
  inside_polygon boolean,
  zone_verified boolean not null default false,
  anti_spoof_status text,
  anti_spoof_notes text,
  manual_override_status text,
  manual_override_reason text,
  worked_on_week_off boolean not null default false,
  comp_off_earned numeric(4, 2) not null default 0,
  shift_code text,
  created_at timestamptz not null default now()
);

create index if not exists idx_attendance_tenant_date on public.attendance_logs(tenant_id, date);

-- 6. Leaves
create table if not exists public.leaves (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  staff_id uuid references public.staff(id) on delete cascade,
  emp_id text not null,
  type text not null,
  days numeric(4, 2) not null,
  duration_mode text,
  request_kind text,
  start_date date not null,
  end_date date not null,
  year integer not null,
  month integer not null,
  reason text,
  status text not null default 'PENDING'
    check (status in ('PENDING', 'APPROVED', 'REJECTED')),
  reviewed_by text,
  attachments jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_leaves_tenant on public.leaves(tenant_id, year, month);

-- 7. Leave Balances
create table if not exists public.leave_balances (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  staff_id uuid not null references public.staff(id) on delete cascade,
  year integer not null,
  el_balance numeric(5, 2) not null default 0,
  sl_balance numeric(5, 2) not null default 0,
  co_balance numeric(5, 2) not null default 0,
  updated_at timestamptz not null default now(),
  unique (tenant_id, staff_id, year)
);

create index if not exists idx_leave_balances_tenant on public.leave_balances(tenant_id);

-- 8. Checklist Logs
create table if not exists public.checklist_logs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  staff_id uuid references public.staff(id) on delete cascade,
  emp_id text not null,
  emp_name text not null,
  emp_code text,
  department text,
  track text not null,
  room_name text not null,
  date date not null,
  submitted_time text,
  checked_items jsonb not null default '[]'::jsonb,
  notes text,
  attachments jsonb not null default '[]'::jsonb,
  status text not null default 'RECORDED',
  created_at timestamptz not null default now()
);

create index if not exists idx_checklist_logs_tenant on public.checklist_logs(tenant_id, date);

-- Enable Row-Level Security (RLS) on all tables
alter table public.tenants enable row level security;
alter table public.tenant_members enable row level security;
alter table public.branches enable row level security;
alter table public.staff enable row level security;
alter table public.attendance_logs enable row level security;
alter table public.leaves enable row level security;
alter table public.leave_balances enable row level security;
alter table public.checklist_logs enable row level security;

-- Strict Tenant-Scoped RLS Policies
create policy "tenants_select_member" on public.tenants
  for select using (public.is_tenant_member(id));

create policy "tenants_update_admin" on public.tenants
  for update using (public.is_tenant_admin(id));

create policy "tenant_members_select_member" on public.tenant_members
  for select using (public.is_tenant_member(tenant_id));

create policy "tenant_members_manage_admin" on public.tenant_members
  for all using (public.is_tenant_admin(tenant_id))
  with check (public.is_tenant_admin(tenant_id));

create policy "branches_select_member" on public.branches
  for select using (public.is_tenant_member(tenant_id));

create policy "branches_manage_admin" on public.branches
  for all using (public.is_tenant_admin(tenant_id))
  with check (public.is_tenant_admin(tenant_id));

create policy "staff_select_member" on public.staff
  for select using (public.is_tenant_member(tenant_id));

create policy "staff_manage_admin" on public.staff
  for all using (public.is_tenant_admin(tenant_id))
  with check (public.is_tenant_admin(tenant_id));

create policy "attendance_select_member" on public.attendance_logs
  for select using (public.is_tenant_member(tenant_id));

create policy "attendance_insert_member" on public.attendance_logs
  for insert with check (public.is_tenant_member(tenant_id));

create policy "attendance_update_admin" on public.attendance_logs
  for update using (public.is_tenant_admin(tenant_id));

create policy "leaves_select_member" on public.leaves
  for select using (public.is_tenant_member(tenant_id));

create policy "leaves_insert_member" on public.leaves
  for insert with check (public.is_tenant_member(tenant_id));

create policy "leaves_update_admin" on public.leaves
  for update using (public.is_tenant_admin(tenant_id));

create policy "leave_balances_select_member" on public.leave_balances
  for select using (public.is_tenant_member(tenant_id));

create policy "leave_balances_manage_admin" on public.leave_balances
  for all using (public.is_tenant_admin(tenant_id))
  with check (public.is_tenant_admin(tenant_id));

create policy "checklist_select_member" on public.checklist_logs
  for select using (public.is_tenant_member(tenant_id));

create policy "checklist_insert_member" on public.checklist_logs
  for insert with check (public.is_tenant_member(tenant_id));

create policy "checklist_update_admin" on public.checklist_logs
  for update using (public.is_tenant_admin(tenant_id));
