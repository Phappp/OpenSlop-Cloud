-- Automatic rental is opt-in. Existing users remain manual until they choose
-- Auto Rental Within Approved Budget in the provider settings.
alter table vastai_settings
  drop constraint if exists vastai_settings_operation_mode_check;

alter table vastai_settings
  add constraint vastai_settings_operation_mode_check
  check (operation_mode in ('persistent', 'stop', 'ephemeral', 'smart-auto'));

alter table vastai_settings
  add column if not exists rental_mode text not null default 'manual'
    check (rental_mode in ('manual', 'auto-approved')),
  add column if not exists daily_budget_usd numeric not null default 5
    check (daily_budget_usd >= 0 and daily_budget_usd <= 100),
  add column if not exists monthly_budget_usd numeric not null default 20
    check (monthly_budget_usd >= 0 and monthly_budget_usd <= 1000);

alter table vastai_settings
  drop constraint if exists vastai_settings_auto_start_check;

alter table vastai_settings
  alter column auto_start set default true;
