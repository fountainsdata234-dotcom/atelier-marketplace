do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_non_admin_reserved_identity_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_non_admin_reserved_identity_check
      check (
        role = 'admin'
        or lower(regexp_replace(
          coalesce(name, '') || ' ' || coalesce(handle, '') || ' ' || coalesce(shop_name, ''),
          '[^a-z0-9]+',
          ' ',
          'g'
        )) !~ '(^| )(admin|administrator|owner|site owner|boss|super admin|super administrator|oba)( |$)'
      );
  end if;
end
$$;
