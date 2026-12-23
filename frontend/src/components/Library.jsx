import { useEffect, useState } from 'react';
import { ArrowUp, ArrowDown, X } from 'lucide-react';
import { SongRow } from './SongRow';
import { resolveTracks } from '../useLibrary';


const pill = 'rounded-full border-2 border-black px-3 py-1 text-sm font-semibold bg-white hover:bg-black hover:text-white';
const input = 'min-w-0 flex-1 rounded-xl border-2 border-black px-3 py-2 text-sm';

function TrackList({ ids, events, onPlay, current, change, unlike }) {
  const [state, setState] = useState({});
  const key = [...new Set(ids)].join(',');
  useEffect(() => {
    let live = true;
    resolveTracks(key ? key.split(',') : []).then(rows => {
      if (live) setState({ key, rows });
    }).catch(error => { if (live) setState({ key, error }); });
    return () => { live = false; };
  }, [key]);
  if (!ids.length) return <p>No songs here yet.</p>;
  if (state.key !== key) return <p role="status">Loading songs…</p>;
  if (state.error) return <p role="alert">{state.error.message}</p>;
  function move(i, step) {
    const next = ids.slice();
    next.splice(i, 1);
    if (step) next.splice(i + step, 0, ids[i]);
    change(next);
  }
  return ids.map((id, i) => {
    const song = state.rows.find(s => s.id === id);
    const event = events?.[i];
    return <div key={event?.id || id} className="flex items-center gap-2">
      <div className="flex-1 min-w-0">
        {event && <small>{new Date(event.played_at).toLocaleString()}{event.skipped && ' · Skipped'}</small>}
        {song ? <SongRow song={song} onPlay={s => onPlay(s, state.rows)} isActive={current?.id === id} />
          : <p className="py-3">Unavailable video</p>}
      </div>
      {unlike && <button title="Unlike" onClick={() => unlike(id)}><X size={18} /></button>}
      {change && <>
        <button disabled={!i} title="Move up" onClick={() => move(i, -1)}><ArrowUp size={16} /></button>
        <button disabled={i === ids.length - 1} title="Move down" onClick={() => move(i, 1)}><ArrowDown size={16} /></button>
        <button title="Remove" onClick={() => move(i, 0)}><X size={18} /></button>
      </>}
    </div>;
  });
}

function Notes({ song, library }) {
  const note = library.data.notes.find(n => n.video_id === song.id);
  const [status, setStatus] = useState('');
  return <details className="text-sm">
    <summary className="cursor-pointer">Label this song for better recommendations</summary>
    <form className="flex flex-wrap gap-2 py-2" onSubmit={async e => {
      e.preventDefault();
      const row = await library.note(song.id, Object.fromEntries(new FormData(e.currentTarget)));
      setStatus(row ? 'Saved' : 'Could not save');
    }}>
      {['artist', 'genre', 'title'].map(key => <input key={key} className={input} name={key}
        placeholder={'Your ' + key} aria-label={key} maxLength={80} defaultValue={note?.[key]} />)}
      <button className={pill}>Save labels</button>{status}
    </form>
  </details>;
}

export function QueueRows({ queue, position, playAt, editQueue, filling, queueMessage,
  extend, refresh, autoplay, toggleAutoplay }) {
  const editable = Boolean(editQueue);
  function move(i, delta) {
    const rows = [...queue];
    const [item] = rows.splice(i, 1);
    if (delta) rows.splice(i + delta, 0, item);
    editQueue(rows);
  }
  const order = queue.map((_, i) => i);
  const visible = editable ? order : order.slice(position + 1, position + 9);
  return <>
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <button className={pill} disabled={filling || (queue.length >= 200 && position <= 0)} onClick={extend}>
        {filling ? 'Finding songs...' : 'Add suggestions'}
      </button>
      {position >= 0 && <button className="underline" disabled={filling} onClick={refresh}>Refresh Up Next</button>}
      <label><input className="accent-black" type="checkbox" checked={autoplay} onChange={toggleAutoplay} /> Autoplay</label>
    </div>
    {queueMessage && <p className="text-sm text-gray-700" role="status">{queueMessage}</p>}
    {!filling && !visible.length && <p>No songs here yet.</p>}
    {visible.map(i => {
      const song = queue[i];
      return <div key={i} className="flex items-center gap-2">
        <div className="flex-1 min-w-0">
          <SongRow song={song} onPlay={() => playAt(i)} isActive={i === position} />
        </div>
        {editable && <>
          <button title="Move up" disabled={!i} onClick={() => move(i, -1)}><ArrowUp size={16} /></button>
          <button title="Move down" disabled={i === queue.length - 1} onClick={() => move(i, 1)}><ArrowDown size={16} /></button>
          <button title="Remove" onClick={() => move(i, 0)}><X size={18} /></button>
        </>}
      </div>;
    })}
  </>;
}

export default function Library({ page, library, current, onPlay, ...queueProps }) {
  const { favorites, playlists, listens } = library.data;
  const [selected, select] = useState('');
  const list = playlists.find(p => p.id === selected) || playlists[0];
  const tracks = { current, onPlay };
  const history = listens.map(l => l.video_id);
  const recent = [...new Set(history)].slice(0, 12);
  return <section className="space-y-4 pb-6">
    <h2 className="font-pixel text-4xl">{page}</h2>
    {page === 'Playlists' && <>
      <form className="flex gap-2" onSubmit={async e => {
        e.preventDefault();
        const form = e.currentTarget;
        const row = await library.playlist({ name: form.elements.namedItem('title').value.trim() });
        if (row) { select(row.id); form.reset(); }
      }}>
        <input className={input} name="title" required maxLength={80} placeholder="New playlist name" />
        <button className={pill}>Create</button>
      </form>
      <div className="flex flex-wrap gap-2">{playlists.map(p =>
        <button key={p.id} className={pill} aria-pressed={list?.id === p.id} onClick={() => select(p.id)}>{p.name}</button>)}</div>
      {current && <Notes key={current.id} song={current} library={library} />}
      {list ? <>
        <form key={list.id + list.name} className="flex gap-2 flex-wrap" onSubmit={e => {
          e.preventDefault();
          library.playlist({ name: new FormData(e.currentTarget).get('name').trim() }, list.id);
        }}>
          <input className={input} aria-label="Playlist name" required maxLength={80} name="name" defaultValue={list.name} />
          <button className={pill}>Rename</button>
          <button type="button" className={pill} onClick={() => {
            if (confirm('Delete this playlist?')) library.deletePlaylist(list.id);
          }}>Delete</button>
        </form>
        {current && <button className={pill} disabled={list.tracks.includes(current.id) || list.tracks.length >= 200}
          onClick={() => library.playlist({ tracks: [...list.tracks, current.id] }, list.id)}>
          {list.tracks.includes(current.id) ? 'Already saved' : 'Add current song'} · {list.name}
        </button>}
        <TrackList {...tracks} ids={list.tracks} change={order => library.playlist({ tracks: order }, list.id)} />
      </> : <p>Create a playlist to save the current song.</p>}
    </>}
    {page === 'My Library' && <>
      <h3 className="font-bold">Liked songs</h3>
      <TrackList {...tracks} ids={favorites.map(f => f.video_id)} unlike={library.like} />
      <h3 className="font-bold">Recently played</h3>
      <TrackList {...tracks} ids={recent} />
    </>}
    {page === 'History' && <>
      <button className={pill} onClick={() => { if (confirm('Clear all listening history?')) library.clearHistory(); }}>Clear history</button>
      <TrackList {...tracks} ids={history} events={listens} />
    </>}
    {page === 'Queue' && <QueueRows {...queueProps} />}
  </section>;
}
