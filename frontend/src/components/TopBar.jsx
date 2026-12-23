import { Search, UserCircle2, X, Music } from 'lucide-react';
import { useState, useRef, useEffect, useCallback } from 'react';

import { apiFetch } from '../api';
import { Link } from 'react-router-dom';

function useDebounce(value, delay) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

export default function TopBar({ onPlaySong, onAdd }) {
  const [query,       setQuery]       = useState('');
  const [results,     setResults]     = useState([]);
  const [isLoading,   setIsLoading]   = useState(false);
  const [showDropdown,setShowDropdown]= useState(false);
  const containerRef  = useRef(null);
  const debouncedQ    = useDebounce(query, 350);

  const [error, setError] = useState('');
  // Fetch as user types
  useEffect(() => {
    setError('');
    if (!debouncedQ.trim()) { setResults([]); setShowDropdown(false); setIsLoading(false); return; }
    let live = true;
    setIsLoading(true);
    apiFetch(`/api/search?q=${encodeURIComponent(debouncedQ)}&limit=6`)
      .then(r => r.json())
      .then(d => {
        if (!live) return;
        if (!d.results?.length) setError('No songs found.');
        setResults(d.results || []);
        setShowDropdown(true);
      })
      .catch(e => { if (live) { setError(e.message); setResults([]); } })
      .finally(() => { if (live) setIsLoading(false); });
    return () => { live = false; };
  }, [debouncedQ]);

  // Close dropdown on outside click
  useEffect(() => {
    const handler = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const handleSelect = useCallback((song) => {
    onPlaySong(song);
    setShowDropdown(false);
    setQuery('');
  }, [onPlaySong]);

  const clearSearch = () => { setQuery(''); setResults([]); setShowDropdown(false); };

  const formatDuration = (sec) => {
    if (!sec) return '';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <div className="flex items-center gap-3 md:gap-6 w-full relative z-50">
      {/* Logo — visible on desktop (sidebar hides it on ≥lg already) */}
      <h1 className="font-pixel text-4xl md:text-5xl tracking-widest flex-shrink-0 hidden lg:block">GASA</h1>

      {/* Search */}
      <div ref={containerRef} className="flex-1 relative max-w-2xl mx-auto lg:mx-0">
        <div className="relative flex items-center">
          <Search className="absolute left-4 text-black pointer-events-none" size={18} strokeWidth={2.5} />
          <input
            type="text"
            placeholder="Search for songs, artists…"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onFocus={() => results.length && setShowDropdown(true)}
            className="w-full bg-white rounded-full border-2 border-black py-2.5 pl-11 pr-10 text-base font-medium placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-black/30 transition"
          />
          {query && (
            <button onClick={clearSearch} className="absolute right-4 text-gray-400 hover:text-black transition">
              <X size={16} />
            </button>
          )}
          {isLoading && (
            <div className="absolute right-10 w-4 h-4 border-2 border-black border-t-transparent rounded-full animate-spin" />
          )}
        </div>

        {error && <p role="alert" className="absolute bg-white p-2 rounded-xl">{error}</p>}
        {showDropdown && results.length > 0 && (
          <div className="absolute top-full mt-2 left-0 right-0 bg-white border-2 border-black rounded-2xl shadow-2xl overflow-hidden z-50">
            <div className="max-h-80 overflow-y-auto divide-y divide-gray-100">
              {results.map((song, i) => (
                <div key={song.id || i} className="flex items-center">
                <button
                  onClick={() => handleSelect(song)}
                  className="flex-1 min-w-0 flex items-center gap-3 px-4 py-3 hover:bg-[#E4E4E4] transition text-left group"
                >
                  {/* Thumbnail */}
                  <div className="w-10 h-10 flex-shrink-0 bg-black rounded-lg overflow-hidden">
                    {song.thumbnail
                      ? <img src={song.thumbnail} alt="" className="w-full h-full object-cover opacity-90" />
                      : <div className="w-full h-full flex items-center justify-center"><Music size={16} className="text-white/50" /></div>
                    }
                  </div>
                  {/* Info */}
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-sm text-black truncate">{song.title}</p>
                    <p className="text-xs text-gray-500 truncate">{song.artist}</p>
                  </div>
                  {/* Duration */}
                  <span className="text-xs text-gray-400 flex-shrink-0 font-pixel">
                    {formatDuration(song.duration)}
                  </span>
                </button>
                <button type="button" className="text-xl p-3" title="Add to queue"
                  aria-label={'Add ' + song.title + ' to queue'} onClick={() => {
                    onAdd(song);
                    clearSearch();
                  }}>+</button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Profile */}
      <Link to="/account" aria-label="Account" className="flex-shrink-0 ml-auto">
        <UserCircle2 size={36} className="text-black" strokeWidth={1.5} />
      </Link>
    </div>
  );
}
