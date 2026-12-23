begin;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text check (char_length(display_name) between 1 and 80),
  created_at timestamptz not null default now()
);

create table public.invites (
  code uuid primary key default gen_random_uuid(),
  email text not null check (btrim(email) <> ''),
  expires_at timestamptz not null default now() + interval '7 days',
  redeemed_at timestamptz,
  redeemed_by uuid references auth.users(id) on delete set null
);

alter table public.profiles enable row level security;
alter table public.invites enable row level security;
revoke all on public.profiles, public.invites from public, anon, authenticated;
-- No client policies for invites. Only the SQL editor and trigger need access.
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;
create policy read_self on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy edit_self on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create function public.register_invited_user() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- A concurrent update must recheck redeemed_at after acquiring the row lock.
  update public.invites
     set redeemed_at = now(), redeemed_by = new.id
   where code = nullif(new.raw_user_meta_data ->> 'invite_code', '')::uuid
     and lower(btrim(email)) = lower(btrim(new.email))
     and redeemed_at is null and expires_at > now();
  if not found then
    raise exception 'Invitation required';
  end if;
  insert into public.profiles (id) values (new.id);
  return new;
end;
$$;
revoke all on function public.register_invited_user() from public, anon, authenticated;
create trigger gasa_signup after insert on auth.users
  for each row execute function public.register_invited_user();

commit;
