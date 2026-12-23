import { Music, PlayCircle } from 'lucide-react';

export function SongRow({ song, onPlay, isActive }) {
  return (
    <button
      onClick={() => onPlay(song)}
      className={`w-full flex items-center gap-4 group rounded-2xl px-3 py-2 -mx-3 transition-colors
        ${isActive ? 'bg-black/10' : 'hover:bg-black/5'}`}
    >
      {/* Thumb */}
      <div className="w-14 h-14 rounded-xl bg-black overflow-hidden flex-shrink-0 shadow-sm relative">
        {song.thumbnail
          ? <img src={song.thumbnail} alt="" className="w-full h-full object-cover opacity-85" />
          : <div className="w-full h-full flex items-center justify-center"><Music size={18} className="text-white/40" /></div>
        }
      </div>
      {/* Text */}
      <div className="flex-1 min-w-0 text-left">
        <p className={`font-pixel text-sm sm:text-base leading-tight truncate ${isActive ? 'text-black font-bold' : 'text-black'}`}>
          {song.title}
        </p>
        <p className="font-sans text-xs text-gray-500 font-medium truncate mt-0.5">{song.artist}</p>
        {song.reason && <span className="text-xs">Gasa · {song.reason}</span>}
      </div>
      {/* Play icon */}
      <PlayCircle
        size={28}
        strokeWidth={1.5}
        className={`flex-shrink-0 transition-transform ${isActive ? 'text-black scale-110' : 'text-gray-400 group-hover:text-black group-hover:scale-110'}`}
      />
    </button>
  );
}

