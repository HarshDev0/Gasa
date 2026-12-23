import { Home, Heart, ListMusic } from 'lucide-react';

const NAV = [
  { icon: Home, label: 'Home' },
  { icon: Heart, label: 'My Library' },
  { icon: ListMusic, label: 'Playlists' },
];

export default function Sidebar({ page, navigate }) {
  return (
    <>
      {/* Logo */}
      <span className="font-pixel text-2xl leading-none select-none">G</span>

      {/* Nav icons */}
      <div className="flex flex-col items-center gap-7 mt-4">
        {NAV.map(({ icon: Icon, label }) => (
          <button
            key={label}
            title={label} onClick={() => navigate(label)}
            className={`transition-transform hover:scale-110 ${page === label ? 'text-black' : 'text-gray-400 hover:text-black'}`}
          >
            <Icon fill={page === label ? 'currentColor' : 'none'} size={26} strokeWidth={1.8} />
          </button>
        ))}
      </div>
    </>
  );
}
