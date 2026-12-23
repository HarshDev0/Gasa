-- One round trip for a bounded, private recommendation snapshot.
create or replace function public.gasa_signals() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'interests', p.interests,
    'likes', array(select video_id from public.favorites where user_id = p.id
                   order by created_at desc limit 500),
    'saved', array(select distinct unnest(tracks) from public.playlists where user_id = p.id limit 500),
    'collections', coalesce((select jsonb_agg(collection) from
      (select name, tracks from public.playlists where user_id = p.id order by id limit 50) collection),
      '[]'::jsonb),
    'history', coalesce((select jsonb_agg(h order by h.played_at desc) from
      (select video_id, played_at, skipped from public.listens where user_id = p.id
       order by played_at desc limit 200) h), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(n) from
      (select video_id, artist, genre, title from public.track_notes where user_id = p.id
       order by video_id limit 500) n), '[]'::jsonb)
  )
  from public.profiles p where p.id = (select auth.uid())
$$;
revoke all on function public.gasa_signals() from public, anon;
grant execute on function public.gasa_signals() to authenticated;
