-- Per-user Vast.ai guardrails. This table contains policy only; API keys remain
-- in provider_keys/Vault and are never copied here.
create table if not exists vastai_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  gpu_preference text not null default 'rtx-3060' check (gpu_preference in ('rtx-3060', 'rtx-3090')),
  max_price_3060_usd numeric not null default 0.09 check (max_price_3060_usd >= 0 and max_price_3060_usd <= 0.09),
  max_price_3090_usd numeric not null default 0.20 check (max_price_3090_usd >= 0 and max_price_3090_usd <= 0.20),
  min_system_ram_gb integer not null default 32 check (min_system_ram_gb >= 32),
  disk_gb integer not null default 100 check (disk_gb >= 100),
  verified_only boolean not null default true check (verified_only),
  min_reliability numeric not null default 0.99 check (min_reliability >= 0.99 and min_reliability <= 1),
  rental_type text not null default 'on-demand' check (rental_type = 'on-demand'),
  budget_usd numeric not null default 5 check (budget_usd >= 0 and budget_usd <= 5),
  max_runtime_minutes integer not null default 120 check (max_runtime_minutes between 1 and 120),
  idle_timeout_minutes integer not null default 5 check (idle_timeout_minutes between 1 and 5),
  auto_start boolean not null default false check (not auto_start),
  auto_stop boolean not null default true check (auto_stop),
  max_concurrent_instances integer not null default 1 check (max_concurrent_instances = 1),
  consent_required boolean not null default true check (consent_required),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists vastai_settings_set_updated_at on vastai_settings;
create trigger vastai_settings_set_updated_at
  before update on vastai_settings
  for each row execute function public.set_updated_at();

alter table vastai_settings enable row level security;
create policy "vastai_settings_select_own" on vastai_settings
  for select using ((select auth.uid()) = user_id);
create policy "vastai_settings_insert_own" on vastai_settings
  for insert with check ((select auth.uid()) = user_id);
create policy "vastai_settings_update_own" on vastai_settings
  for update using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

grant select, insert, update on vastai_settings to authenticated;
