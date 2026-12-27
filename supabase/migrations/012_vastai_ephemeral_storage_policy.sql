-- Ephemeral workers keep only a temporary processing volume on Vast.ai.
-- Existing rows are preserved; only the lower bound and default for future
-- rows change after the offline storage audit.
alter table vastai_settings
  drop constraint if exists vastai_settings_disk_gb_check;

alter table vastai_settings
  alter column disk_gb set default 40;

alter table vastai_settings
  add constraint vastai_settings_disk_gb_check check (disk_gb >= 32);
