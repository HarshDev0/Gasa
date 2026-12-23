import { useState, useEffect } from 'react';
import { useRecommendations } from './recommendations';
import Sidebar from './components/Sidebar';
import TopBar from './components/TopBar';
import Player from './components/Player';
import Discovery from './components/Discovery';

import useYouTube from './useYouTube';

import usePlaybackQueue from './usePlaybackQueue';
import useLibrary from './useLibrary';
import Library from './components/Library';

function App({ profile, onboarding }) {
  const library = useLibrary(profile.id);
  const [page, setPage] = useState('Home');
  const [dismissed, dismiss] = useState(false);
  const [compact, setCompact] = useState(() => window.innerWidth < 1024);
  useEffect(() => {
    const query = window.matchMedia('(min-width: 1024px)');
    const update = () => setCompact(!query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  const recommend = useRecommendations(profile.interests);
  const player = usePlaybackQueue(library, recommend);
  const { currentSong, playSong, editQueue, queue, position, playAt, filling,
    queueMessage, extend, refresh, autoplay, toggleAutoplay } = player;
  const playback = useYouTube(currentSong, player.ended, player.started, player.unavailable);
  const queueProps = { queue, position, playAt, filling, queueMessage, extend, refresh, autoplay, toggleAutoplay };

  if (!player.ready) return (
    <div className="grid h-dvh place-content-center bg-[#E4E4E4] text-center">
      <h1 className="font-pixel text-5xl">GASA</h1>
      {library.error ? <p role="alert">{library.error} <button className="underline" onClick={library.reload}>Retry</button></p>
        : <p role="status">Restoring queue...</p>}
    </div>
  );

  return (
    <div className="flex h-dvh bg-[#E4E4E4] font-sans overflow-hidden">
      <div className="hidden lg:flex w-16 xl:w-20 flex-shrink-0 flex-col items-center pt-6 gap-8 border-r border-black/10">
        <Sidebar page={page} navigate={setPage} />
      </div>
      <div className="flex-1 flex flex-col overflow-hidden">
        <div className="lg:px-6 xl:px-10 lg:pt-6 lg:pb-2 flex-shrink-0">
          <TopBar onPlaySong={playSong} onAdd={song => { player.addManual(song); setPage('Queue'); }} />
        </div>
        <div className="flex-1 min-h-0 flex flex-col-reverse lg:grid lg:grid-cols-12">
          <div className="lg:col-span-4 border-t-2 border-black lg:border-t-0 lg:border-r lg:border-black/10 overflow-y-auto max-h-[75dvh] lg:max-h-none shrink-0 px-4 pt-3 pb-5 lg:px-6 xl:px-8 lg:py-4">
            <Player {...playback} compact={compact} currentSong={currentSong}
              isShuffled={player.isShuffled} onToggleShuffle={player.toggleShuffle}
              liked={library.liked(currentSong?.id)}
              onLike={() => library.data && library.like(currentSong.id)}
              onSave={() => setPage('Playlists')}
              onNext={player.next}
              onPrev={() => playback.progress > 3 ? playback.onSeek(0) : player.previous()}
            />
          </div>
          <div className="flex-1 lg:col-span-8 overflow-y-auto px-4 pb-4 lg:px-6 xl:px-10 lg:py-4">
            <nav className="flex gap-2 overflow-x-auto pb-4" aria-label="Music">
              {['Home', 'My Library', 'Playlists', 'History', 'Queue'].map(name =>
                <button key={name} onClick={() => setPage(name)} aria-pressed={page === name}
                  className="shrink-0 rounded-full border-2 border-black px-3 py-1 text-sm font-semibold aria-pressed:bg-black aria-pressed:text-white">{name}</button>)}
            </nav>
            {library.error && <p role="alert" className="mb-3">{library.error} <button className="underline" onClick={library.reload}>Retry</button></p>}
            {profile.onboarded === false && !dismissed && <div className="rounded-2xl bg-white p-4 mb-5">
              <button className="float-right underline" onClick={() => dismiss(true)}>Later</button>
              <h2 className="font-pixel text-3xl">Make Gasa yours</h2>
              {onboarding}
            </div>}
            {page === 'Home' ? <Discovery onPlaySong={playSong} currentSong={currentSong} recommend={recommend} {...queueProps} />
              : library.data ? <Library key={page} page={page} library={library} current={currentSong}
                onPlay={playSong} editQueue={editQueue} {...queueProps} />
                : !library.error && <p>Loading library…</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

export default App;
