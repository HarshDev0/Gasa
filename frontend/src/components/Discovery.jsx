import { useEffect, useState, useCallback, useRef } from 'react';
import { Loader2, Music, RefreshCw } from 'lucide-react';

import { QueueRows } from './Library';
import { apiFetch } from '../api';

import { SongRow } from './SongRow';

function CategoryCard({ song, onPlay, isActive }) {
  return (
    <button
      onClick={() => onPlay(song)}
      className="flex flex-col items-center group cursor-pointer"
    >
      <div className={`w-full aspect-square rounded-2xl overflow-hidden bg-black mb-2 shadow-md ring-2 transition-all
        ${isActive ? 'ring-black scale-95' : 'ring-transparent group-hover:ring-black/30 group-hover:scale-[0.97]'}`}>
        {song?.thumbnail
          ? <img src={song.thumbnail} alt="" className="w-full h-full object-cover opacity-80" />
          : <div className="w-full h-full flex items-center justify-center"><Music size={24} className="text-white/30" /></div>
        }
      </div>
      <span className="font-pixel text-xs sm:text-sm leading-tight truncate w-full text-center">{song?.title || '—'}</span>
      <span className="font-sans text-[11px] text-gray-500 font-medium truncate w-full text-center">{song?.artist || ''}</span>
    </button>
  );
}

export default function Discovery({ onPlaySong, currentSong, recommend, ...queueProps }) {
  const [error, setError] = useState('');
  const [recommendationError, setRecommendationError] = useState('');
  const categoryRequest = useRef(0);
  const [categories,       setCategories]       = useState([]);
  const [activeCategory,   setActiveCategory]   = useState(null);
  const [categoryResults,  setCategoryResults]  = useState([]);
  const [catLoading,       setCatLoading]       = useState(false);
  const [recommendations,           setRecommendations]           = useState([]);
  const [loadingRecommendations,        setLoadingRecommendations]        = useState(false);
  const [featuredCards,    setFeaturedCards]    = useState([]);
  const [section, setSection] = useState('mix');
  const [refresh, setRefresh] = useState(0);

  // ── Load categories list ────────────────────────────────────────────────
  useEffect(() => {
    const controller = new AbortController();
    apiFetch('/api/categories', { signal: controller.signal })
      .then(r => r.json())
      .then(d => {
        setCategories(d.categories || []);
      })
      .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, []);

  const loadCategory = useCallback(async (cat) => {
    const request = ++categoryRequest.current;
    setError('');
    setActiveCategory(cat.id);
    setCatLoading(true);
    try {
      const res  = await apiFetch(`/api/category/${cat.id}?limit=8`);
      const data = await res.json();
      if (categoryRequest.current !== request) return;
      setCategoryResults(data.results || []);
      setFeaturedCards((data.results || []).slice(0, 4));
    } catch (e) {
      if (categoryRequest.current !== request) return;
      setCategoryResults([]);
      setFeaturedCards([]);
      setError(e.message);
    } finally {
      if (categoryRequest.current === request) setCatLoading(false);
    }
  }, []);

  // Discovery stays separate from the actual queue shown above it.
  useEffect(() => {
    const controller = new AbortController();
    setRecommendationError('');
    setLoadingRecommendations(true);
    recommend({ section, seed: section === 'similar' ? currentSong?.id : undefined,
      rotation: refresh, signal: controller.signal })
      .then(rows => {
        if (!controller.signal.aborted) setRecommendations(rows);
      })
      .catch(error => {
        if (!controller.signal.aborted) {
          setRecommendations([]);
          setRecommendationError(error.message);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingRecommendations(false);
      });
    return () => controller.abort();
  }, [section === 'similar' ? currentSong?.id : null, refresh, section, recommend]);

  const handlePlayFromCategory = song => onPlaySong(song);
  const playRecommendation = song => onPlaySong(song);
  const refreshRecommendations = () => setRefresh(value => value + 1);

  return (
    <div className="flex flex-col gap-8 pb-4">

      {currentSong && <section className="space-y-3">
        <h2 className="font-pixel text-4xl">Up next</h2>
        <QueueRows {...queueProps} />
      </section>}
      <section>
        <div className="flex justify-between items-center mb-4">
          <h2 className="font-pixel text-3xl sm:text-4xl lg:text-5xl">Made for You</h2>
          <button
            onClick={refreshRecommendations}
            className="flex items-center gap-1.5 font-sans text-sm font-bold hover:opacity-70 transition"
            title="Refresh recommendations"
          >
            <RefreshCw size={14} className={loadingRecommendations ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>

        <div className="flex flex-wrap gap-2 mb-4">
          {Object.entries({ mix: 'Made for You', artists: 'Based on Your Artists', recent: 'Recently Enjoyed',
            similar: 'Similar Music', discover: 'Discover Something New' }).map(([id, name]) =>
            <button key={id} aria-pressed={section === id} className="rounded-full px-3 py-1 text-sm border-2 border-black bg-white aria-pressed:bg-black aria-pressed:text-white"
              onClick={() => { setSection(id); setRefresh(0); }}>{name}</button>)}
        </div>
        <p className="mb-3 text-xs">Selected by Gasa · Videos from YouTube</p>
        {recommendationError ? <p role="alert">{recommendationError}</p> : loadingRecommendations ? (
          <div className="flex flex-col gap-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex items-center gap-4">
                <div className="w-14 h-14 rounded-xl bg-black/20 animate-pulse flex-shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 bg-black/20 rounded animate-pulse w-3/4" />
                  <div className="h-2 bg-black/10 rounded animate-pulse w-1/2" />
                </div>
              </div>
            ))}
          </div>
        ) : recommendations.length > 0 ? (
          <div className="flex flex-col gap-1">
            {recommendations.map((song, i) => (
              <SongRow
                key={song.id || i}
                song={song}
                onPlay={playRecommendation}
                isActive={currentSong?.id === song.id}
              />
            ))}
          </div>
        ) : (
          <p className="text-gray-400 text-sm font-sans py-6 text-center">
            {section === 'recent' ? 'Play a song to start your history.' : 'Try another interest or refresh for more songs.'}
          </p>
        )}
      </section>
      <section>
        <div className="flex justify-between items-end mb-4">
          <h2 className="font-pixel text-3xl sm:text-4xl lg:text-5xl leading-[1.1]">
            Browse music
          </h2>
        </div>

        {error && <p role="alert">{error}</p>}
        {/* Category pills */}
        <div className="flex flex-wrap gap-2 mb-5">
          {categories.map(cat => (
            <button
              key={cat.id}
              onClick={() => loadCategory(cat)}
              className={`px-5 py-2 rounded-full font-pixel text-sm sm:text-base tracking-wide transition-all
                ${activeCategory === cat.id
                  ? 'bg-black text-white scale-105 shadow-md'
                  : 'bg-white border-2 border-black text-black hover:bg-black hover:text-white'
                }`}
            >
              {cat.name}
            </button>
          ))}
        </div>

        {/* Category cards grid */}
        {catLoading ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex flex-col items-center">
                <div className="w-full aspect-square rounded-2xl bg-black/20 animate-pulse mb-2" />
                <div className="h-3 w-3/4 bg-black/20 rounded animate-pulse" />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {featuredCards.map((song, i) => (
              <CategoryCard
                key={song?.id || i}
                song={song}
                onPlay={handlePlayFromCategory}
                isActive={currentSong?.id === song?.id}
              />
            ))}
          </div>
        )}

        {/* Remaining category songs as list */}
        {categoryResults.length > 4 && (
          <div className="mt-4 flex flex-col gap-1">
            {categoryResults.slice(4).map((song, i) => (
              <SongRow
                key={song.id || i}
                song={song}
                onPlay={handlePlayFromCategory}
                isActive={currentSong?.id === song.id}
              />
            ))}
          </div>
        )}
      </section>

    </div>
  );
}
