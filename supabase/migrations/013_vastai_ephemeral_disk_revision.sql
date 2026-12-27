-- The current Distilled FP8 bundle is 11.5967 GiB. Keep existing user
-- values intact while raising the default for future Ephemeral settings.
alter table vastai_settings
  alter column disk_gb set default 45;
