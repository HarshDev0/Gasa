-- Works on a new project and after 202612220001_membership.sql.
begin;

drop trigger if exists gasa_signup on auth.users;
drop function if exists public.register_invited_user();
-- Existing invite records stay private and unused. No invite table is needed.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.profiles add column if not exists username text;

-- Give existing accounts a stable username without revealing their email.
insert into public.profiles (id, username)
select id, 'user_' || left(id::text, 8) from auth.users
on conflict (id) do nothing;
update public.profiles set username = 'user_' || left(id::text, 8)
where username is null;
alter table public.profiles alter column username set not null;
alter table public.profiles add constraint username_format
  check (username ~ '^[A-Za-z0-9_]{3,24}$');
create unique index profiles_username_unique on public.profiles (lower(username));

alter table public.profiles enable row level security;
revoke all on public.profiles from public, anon, authenticated;
grant select on public.profiles to authenticated;
grant update (username) on public.profiles to authenticated;
drop policy if exists read_self on public.profiles;
drop policy if exists edit_self on public.profiles;
create policy read_self on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy edit_self on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create function public.create_gasa_profile() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, username)
  values (new.id, btrim(new.raw_user_meta_data ->> 'username'));
  return new;
end;
$$;
revoke all on function public.create_gasa_profile() from public, anon, authenticated;
create trigger gasa_signup after insert on auth.users
  for each row execute function public.create_gasa_profile();

commit;
