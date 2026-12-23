import { useCallback, useRef } from 'react';
import { apiFetch } from './api';

// Lives inside the keyed authenticated member. Never share impressions across accounts.
export function useRecommendations(interests) {
  const seen = useRef([]);
  const preferenceKey = JSON.stringify([...(interests || [])].sort());
  return useCallback(async ({ seed, section = 'mix', exclude = [], rotation = 0, signal }) => {
    const params = new URLSearchParams({ section, rotation: String(rotation), limit: '8' });
    if (seed) params.set('video_id', seed);
    if (exclude.length) params.set('exclude', [...new Set(exclude)].join(','));
    if (seen.current.length) params.set('seen', seen.current.join(','));
    const path = seed ? 'up-next' : 'for-you';
    const response = await apiFetch('/api/recommendations/' + path + '?' + params, { signal });
    const { results } = await response.json();
    if (signal.aborted) return [];
    const blocked = new Set([...exclude, seed]);
    const rows = results.filter(row => {
      if (blocked.has(row.id)) return false;
      blocked.add(row.id);
      return true;
    });
    if (section !== 'recent') {
      seen.current = [...new Set([...rows.map(t => t.id), ...seen.current])].slice(0, 40);
    }
    return rows;
  }, [preferenceKey]);
}

export function restoreOrder(saved, metadata) {
  const lookup = new Map(metadata.map(t => [t.id, t]));
  const selected = saved.current_position ?? saved.tracks.indexOf(saved.current_id);
  const rows = [];
  let position = -1;
  saved.tracks.forEach((id, i) => {
    if (!lookup.has(id)) return;
    if (selected === i) position = rows.length;
    rows.push({ ...lookup.get(id) });
  });
  return { rows, position };
}

export function appendSuggestions(queue, suggestions) {
  const ids = new Set(queue.map(s => s.id));
  const rows = [...queue];
  for (const song of suggestions) {
    if (rows.length >= 200) break;
    if (ids.has(song.id)) continue;
    ids.add(song.id);
    rows.push(song);
  }
  return rows;
}
