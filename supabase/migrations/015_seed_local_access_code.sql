-- Local OpenSlop access code requested for this workspace.
-- Keep this seed idempotent so local restarts do not create duplicate rows.
insert into public.access_codes (code, is_active, expires_at)
values ('030504', true, null)
on conflict (code) do update
set is_active = excluded.is_active,
    expires_at = excluded.expires_at;
