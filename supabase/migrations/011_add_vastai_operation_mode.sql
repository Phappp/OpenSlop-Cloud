alter table vastai_settings
  add column if not exists operation_mode text not null default 'ephemeral'
  check (operation_mode in ('persistent', 'stop', 'ephemeral'));
