import { useEffect, useRef, useState } from 'react';
import { supabase } from './supabase';
import { apiFetch } from './api';

export async function resolveTracks(ids, prefer) {
  if (prefer && ids.length) {
    const response = await apiFetch('/api/videos?ids=' + ids.join(',') + '&prefer=' + encodeURIComponent(prefer));
    return (await response.json()).results;
  }
  const tracks = [];
  for (let i = 0; i < ids.length; i += 50) {
    const response = await apiFetch('/api/videos?ids=' + ids.slice(i, i + 50).join(','));
    tracks.push(...(await response.json()).results);
  }
  return tracks;
}

async function checked(request) {
  const { data, error } = await request;
  if (error) throw new Error(error.code === '23505' ? 'That name or song is already saved.'
    : 'Library request failed. Check your connection and the library migration.');
  return data;
}

export default function useLibrary(userId) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [attempt, retry] = useState(0);
  const pending = useRef(Promise.resolve());
  const persisted = useRef(null);
  const active = useRef(true);
  const owner = { user_id: userId };
  useEffect(() => {
    let cancelled = false;
    active.current = true;
    const mine = table => supabase.from(table).select('*').eq('user_id', userId);
    Promise.all([
      checked(mine('favorites').order('created_at', { ascending: false })),
      checked(mine('playlists').order('name')),
      checked(mine('listens').order('played_at', { ascending: false }).limit(200)),
      checked(mine('playback_queue').maybeSingle()),
      checked(mine('track_notes')),
    ]).then(([favorites, playlists, listens, queue, notes]) => {
      if (!cancelled) {
        persisted.current = queue;
        setData({ favorites, playlists, listens, queue, notes });
      }
    }).catch(e => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; active.current = false; };
  }, [userId, attempt]);

  // Serialize writes, including rapid Next clicks. Every mutation names its owner.
  function save(request, update) {
    pending.current = pending.current.then(async () => {
      if (!active.current) return;
      const row = await checked(request());
      if (active.current) setData(prev => prev && update(prev, row));
      return row;
    }).catch(e => { if (active.current) setError(e.message); });
    return pending.current;
  }
  const remove = (table, where, update) => save(
    () => supabase.from(table).delete().match({ ...where, ...owner }), update);
  const liked = id => data?.favorites.some(row => row.video_id === id);
  return {
    data, error, setError, reload() { setError(''); retry(n => n + 1); },
    liked,
    like(video_id) {
      if (liked(video_id)) return remove('favorites', { video_id }, d =>
        ({ ...d, favorites: d.favorites.filter(f => f.video_id !== video_id) }));
      return save(() => supabase.from('favorites').insert({ ...owner, video_id }).select().single(),
        (d, row) => ({ ...d, favorites: [row, ...d.favorites] }));
    },
    playlist(values, id) {
      return save(() => (id
        ? supabase.from('playlists').update(values).match({ ...owner, id })
        : supabase.from('playlists').insert({ ...owner, ...values })).select().single(),
      (d, row) => ({ ...d, playlists: id ? d.playlists.map(p => p.id === id ? row : p) : [...d.playlists, row] }));
    },
    deletePlaylist(id) {
      return remove('playlists', { id }, d => ({ ...d, playlists: d.playlists.filter(p => p.id !== id) }));
    },
    queue(tracks, position, background = false) {
      const queue = { tracks, current_id: tracks[position] ?? null, current_position: position < 0 ? null : position };
      // Execute the comparison after earlier local writes have settled. A stale
      // refresh from another tab must never upsert over the newer queue.
      return save(async () => {
        const table = supabase.from('playback_queue');
        const before = persisted.current;
        if (!background) {
          await checked(table.upsert({ ...owner, ...queue }));
        } else if (!before) {
          await checked(table.insert({ ...owner, ...queue }));
        } else {
          let update = table.update(queue).eq('user_id', userId)
            .eq('tracks', '{' + before.tracks.join(',') + '}');
          for (const field of ['current_id', 'current_position']) {
            update = before[field] == null ? update.is(field, null) : update.eq(field, before[field]);
          }
          const row = await checked(update.select('user_id').maybeSingle());
          if (!row) throw new Error('Queue changed elsewhere. Reload to see the latest order.');
        }
        persisted.current = queue;
        return { data: true };
      }, d => ({ ...d, queue }));
    },
    record(id, video_id) {
      return save(() => supabase.from('listens').insert({ ...owner, id, video_id }).select().single(),
        (d, row) => ({ ...d, listens: [row, ...d.listens].slice(0, 200) }));
    },
    skip(id) {
      return save(() => supabase.from('listens').update({ skipped: true }).match({ ...owner, id }),
        d => ({ ...d, listens: d.listens.map(l => l.id === id ? { ...l, skipped: true } : l) }));
    },
    clearHistory() { return remove('listens', {}, d => ({ ...d, listens: [] })); },
    note(video_id, values) {
      return save(() => supabase.from('track_notes').upsert({ ...owner, video_id, ...values }).select().single(),
        (d, row) => ({ ...d, notes: [row, ...d.notes.filter(n => n.video_id !== video_id)] }));
    },
  };
}
