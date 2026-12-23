begin;

alter table public.profiles
  add column if not exists avatar text check (char_length(avatar) <= 12),
  add column if not exists interests text[] not null default '{}' check (cardinality(interests) <= 20),
  add column if not exists onboarded boolean not null default false;
grant update (avatar, interests, onboarded) on public.profiles to authenticated;

-- An ordered array makes a small collection editable in a single atomic write.
create or replace function public.valid_track_order(ids text[]) returns boolean
language sql immutable strict set search_path = '' as $$
  select cardinality(ids) <= 200 and cardinality(ids) = (
    select count(distinct id) from unnest(ids) id where id ~ '^[A-Za-z0-9_-]{11}$'
  )
$$;

create table if not exists public.favorites (
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  video_id text check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  created_at timestamptz not null default now(),
  primary key (user_id, video_id)
);
create index if not exists favorites_recent on public.favorites(user_id, created_at desc);

create table if not exists public.playlists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  tracks text[] not null default '{}' check (public.valid_track_order(tracks)),
  unique (user_id, name)
);

create table if not exists public.playback_queue (
  user_id uuid primary key default auth.uid() references public.profiles on delete cascade,
  tracks text[] not null default '{}' check (public.valid_track_order(tracks)),
  current_id text check (current_id = any(tracks))
);

create table if not exists public.listens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  video_id text not null check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  played_at timestamptz not null default now(),
  skipped boolean not null default false
);
create index if not exists listens_recent on public.listens(user_id, played_at desc);

-- Only labels typed by this user. Never copy YouTube responses into this table.
create table if not exists public.track_notes (
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  video_id text check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  artist text not null default '' check (length(artist) <= 80),
  genre text not null default '' check (length(genre) <= 80),
  title text not null default '' check (length(title) <= 120),
  primary key (user_id, video_id)
);

do $$
declare t text;
begin
  foreach t in array array['favorites','playlists','playback_queue','listens','track_notes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select,insert,update,delete on public.%I to authenticated', t);
    execute format('drop policy if exists own_data on public.%I', t);
    execute format('create policy own_data on public.%I for all to authenticated
      using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
end $$;
commit;
