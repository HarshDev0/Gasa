import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { appendSuggestions, restoreOrder } from './recommendations';
import { resolveTracks } from './useLibrary';

const TARGET = 8;
const remaining = state => state.rows.length - state.index - 1;

// The ref advances synchronously so two quick Next clicks see successive positions.
// The song object changes only on selection, never on an append or reorder.
export default function usePlaybackQueue(library, recommend) {
  const [state, render] = useState({ rows: [], index: -1, song: null, ready: false });
  const live = useRef(state);
  const [job, setJob] = useState(null);
  const request = useRef(null);
  const [message, setMessage] = useState('');
  const [autoplay, setAutoplay] = useState(true);
  const pending = useRef(null);
  const original = useRef(null);
  const rotation = useRef(0);
  const lastRecommend = useRef(recommend);
  const listen = useRef(null);
  const failed = useRef(0);

  function publish(next, save = true) {
    live.current = next;
    render(next);
    if (save) library.queue(next.rows.map(row => row.id), next.index);
  }

  function cancel() {
    request.current?.abort();
    request.current = null;
    setJob(null);
    pending.current = null;
    setMessage('');
  }

  function schedule(mode, snapshot = live.current) {
    if (!snapshot.ready || (!snapshot.song && mode !== 'add')) return;
    const upcoming = remaining(snapshot);
    if (mode === 'start' && upcoming >= 5) return;
    if (mode === 'low' && upcoming >= 3) return;
    if (mode === 'next') mode = upcoming < 3 ? 'low' : 'refresh';
    const refresh = ['refresh', 'preferences', 'explicit'].includes(mode);
    // Preserve the imminent transition and all manually placed rows.
    const keep = mode === 'refresh' ? 2 : 0;
    const replace = refresh ? snapshot.rows.slice(snapshot.index + 1 + keep).filter(s => s.automatic) : [];
    if (mode === 'refresh' && !replace.length) return;
    if (mode === 'explicit' && !replace.length) mode = 'add';
    const count = mode === 'add' ? TARGET : replace.length || TARGET - upcoming;
    if (count <= 0 || (snapshot.rows.length >= 200 && !replace.length && snapshot.index <= 0)) return;
    request.current?.abort();
    setMessage('');
    setJob({ snapshot, replace, count, mode });
  }

  useEffect(() => {
    if (!library.data || live.current.ready) return;
    const saved = library.data.queue;
    let disposed = false;
    async function restore() {
      const legacy = saved?.current_position == null && saved?.current_id;
      const metadata = saved ? await resolveTracks([...new Set(saved.tracks)], legacy) : [];
      if (disposed || live.current.ready) return;
      const { rows, position } = saved ? restoreOrder(saved, metadata) : { rows: [], position: -1 };
      const song = rows[position] ? { ...rows[position], cued: true } : null;
      // Persisted rows have no source marker. Protect them like manual selections.
      const next = { rows, index: position, song, ready: true };
      publish(next, false);
      schedule('start', next);
    }
    restore().catch(error => { if (!disposed) library.setError(error.message); });
    return () => { disposed = true; };
  }, [library.data?.queue, Boolean(library.data)]);

  useLayoutEffect(() => {
    if (lastRecommend.current === recommend) return;
    lastRecommend.current = recommend;
    rotation.current = 0;
    schedule('preferences');
  }, [recommend]);

  useLayoutEffect(() => {
    if (!job) return;
    const { snapshot, replace, count, mode } = job;
    const controller = new AbortController();
    request.current = controller;
    const stale = () => controller.signal.aborted || live.current !== snapshot;
    const timer = setTimeout(async () => {
      try {
        const songs = await recommend({
          seed: snapshot.song?.id, exclude: snapshot.rows.map(row => row.id),
          rotation: mode === 'add' ? ++rotation.current : 0, signal: controller.signal,
        });
        if (stale()) return;
        const fresh = appendSuggestions([], songs.filter(s => !snapshot.rows.some(r => r.id === s.id)))
          .slice(0, count).map(s => ({ ...s, automatic: true }));
        if (!fresh.length) {
          if (mode !== 'refresh') setMessage('No new songs found. Try Add suggestions later.');
          return;
        }
        const rows = snapshot.rows.map(row => replace.includes(row) && fresh.length ? fresh.shift() : row);
        rows.push(...fresh);
        // When the database limit is reached, retire only already played entries.
        const trim = Math.min(Math.max(snapshot.index, 0), Math.max(0, rows.length - 200));
        const next = { ...snapshot, rows: rows.slice(trim, trim + 200), index: snapshot.index - trim };
        const saved = await library.queue(next.rows.map(row => row.id), next.index, true);
        if (stale() || !saved) return;
        original.current = null;
        if (pending.current && remaining(next)) select(next.index + 1, next.rows, 'continue');
        else publish(next, false);
      } catch {
        if (!stale()) setMessage('Could not load more songs. Use Add suggestions to retry.');
      } finally {
        if (!controller.signal.aborted) {
          pending.current = null;
          request.current = null;
          setJob(null);
        }
      }
    }, mode === 'refresh' ? 650 : 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [job, recommend]);

  function select(index, rows = live.current.rows, mode = 'start') {
    if (!rows[index]) return;
    cancel();
    listen.current = null;
    const next = { rows, index, song: { ...rows[index], cued: false }, ready: true };
    publish(next);
    if (mode !== 'continue') schedule(mode, next);
  }

  function playSong(song, list) {
    if (!song?.id || !live.current.ready) return;
    const { rows, index } = live.current;
    const manual = rows.slice(index + 1).filter(s => !s.automatic);
    const selected = list?.findIndex(row => row.id === song.id) ?? -1;
    const source = selected < 0 ? [song] : list.slice(selected);
    const next = [source[0], ...manual, ...source.slice(1).filter(s => !manual.some(m => m.id === s.id))];
    const before = selected > 0 ? list.slice(0, selected) : [];
    if (next.length > 200 && manual.length >= 200) {
      setMessage('Queue full. Remove a song to start a new selection.');
      return;
    }
    const prefix = before.slice(Math.max(0, before.length + next.length - 200));
    original.current = null;
    rotation.current = 0;
    select(prefix.length, [...prefix, ...next].slice(0, 200));
  }

  function advance(source) {
    const current = live.current;
    if (source !== 'click' && !autoplay) return;
    if (source === 'click' && listen.current) {
      library.skip(listen.current);
      listen.current = null;
    }
    if (remaining(current)) {
      select(current.index + 1, current.rows, 'next');
    } else if (!pending.current) {
      pending.current = source;
      if (!job) schedule('low');
    }
  }

  function editQueue(rows, shuffle = false) {
    const current = live.current;
    if (!current.ready) return;
    cancel();
    const index = rows.indexOf(current.rows[current.index]);
    if (!shuffle) original.current = null;
    // Once the user edits the order, keep those exact choices in place.
    const next = { ...current, rows: shuffle ? rows : rows.map(row => ({ ...row, automatic: false })),
      index, song: index < 0 ? null : current.song };
    publish(next);
    schedule('low', next);
  }

  return {
    ready: state.ready, currentSong: state.song, playSong, editQueue,
    queue: state.rows, position: state.index, playAt: index => select(index),
    filling: Boolean(job), queueMessage: message, extend: () => schedule('add'),
    refresh: () => schedule('explicit'), autoplay,
    toggleAutoplay() {
      if (pending.current !== 'click') pending.current = null;
      setAutoplay(on => !on);
    },
    addManual(song) {
      if (live.current.rows.length >= 200) return setMessage('Queue is full.');
      editQueue([...live.current.rows, { ...song }]);
    },
    isShuffled: Boolean(original.current),
    toggleShuffle() {
      const rows = live.current.rows;
      const previous = original.current;
      original.current = previous ? null : rows;
      editQueue(previous || [...rows].sort(() => Math.random() - 0.5), true);
    },
    next: () => advance('click'),
    previous() {
      const { index, rows } = live.current;
      select(index > 0 ? index - 1 : rows.length - 1);
    },
    ended() { advance('ended'); },
    unavailable() {
      if (state.song?.cued || ++failed.current > 3) return;
      advance('unavailable');
    },
    started() {
      failed.current = 0;
      pending.current = null;
      if (state.song && !listen.current) {
        listen.current = crypto.randomUUID();
        library.record(listen.current, state.song.id);
      }
    },
  };
}
