begin;
-- Keep the playlist uniqueness check. Only the playback queue allows repeats.
create or replace function public.valid_queue_order(ids text[]) returns boolean
language sql immutable strict set search_path = '' as $$
  select cardinality(ids) <= 200 and coalesce(array_ndims(ids), 1) = 1
    and coalesce(array_lower(ids, 1), 1) = 1
    and not exists (select 1 from unnest(ids) id
                    where id is null or id !~ '^[A-Za-z0-9_-]{11}$')
$$;
alter table public.playback_queue
  add column if not exists current_position integer,
  drop constraint if exists playback_queue_tracks_check,
  drop constraint if exists playback_queue_position_check;
alter table public.playback_queue
  add constraint playback_queue_tracks_check check (public.valid_queue_order(tracks)),
  add constraint playback_queue_position_check check (
    current_position is null or
    (current_position between 0 and cardinality(tracks)-1
      and current_id is not null and tracks[current_position+1] = current_id)
  );
commit;
