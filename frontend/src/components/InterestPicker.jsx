import { useState } from 'react';

const catalog = {
  artist: [
    'Arijit Singh', 'Shreya Ghoshal', 'A. R. Rahman', 'Anirudh Ravichander', 'Pritam',
    'Diljit Dosanjh', 'AP Dhillon', 'Karan Aujla', 'Sidhu Moose Wala', 'Shubh',
    'Sonu Nigam', 'Sunidhi Chauhan', 'Atif Aslam', 'Mohit Chauhan', 'Vishal Mishra',
    'Kishore Kumar', 'Lata Mangeshkar', 'Asha Bhosle', 'KK', 'Jubin Nautiyal',
    'Ritviz', 'Prateek Kuhad', 'Anuv Jain', 'The Local Train', 'Divine', 'Seedhe Maut',
    'Badshah', 'Yo Yo Honey Singh', 'Ilaiyaraaja', 'Yuvan Shankar Raja', 'S. P. Balasubrahmanyam',
    'Taylor Swift', 'The Weeknd', 'Billie Eilish', 'Ed Sheeran', 'Adele', 'Beyoncé',
    'Coldplay', 'Linkin Park', 'Queen', 'The Beatles', 'Radiohead', 'Arctic Monkeys',
    'Sabrina Carpenter', 'Dua Lipa', 'Bruno Mars', 'Ariana Grande', 'Drake', 'Eminem',
    'Kendrick Lamar', 'SZA', 'BTS', 'BLACKPINK', 'Bad Bunny', 'Daft Punk', 'Avicii',
  ],
  genre: [
    'Bollywood', 'Hindi Pop', 'Punjabi', 'Indian Indie', 'Indian Classical', 'Hindustani',
    'Carnatic', 'Ghazal', 'Sufi', 'Qawwali', 'Desi Hip Hop', 'Tamil Pop', 'Telugu Pop',
    'Pop', 'Rock', 'Classic Rock', 'Alternative', 'Indie', 'Metal', 'Hip Hop', 'Rap',
    'R&B', 'Soul', 'Jazz', 'Blues', 'Classical', 'EDM', 'House', 'Techno', 'Lo-fi',
    'Acoustic', 'Folk', 'Country', 'K-pop', 'J-pop', 'Latin', 'Afrobeats', 'Instrumental',
  ],
};
const label = value => value.replace(/^(artist|genre):/, '');
const normalize = value => label(value).normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export function InterestPicker({ values, onChange }) {
  const [kind, setKind] = useState('artist');
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const needle = normalize(query);
  const options = catalog[kind].filter(name => normalize(name).includes(needle));
  const custom = kind === 'artist' && query.trim() && !options.some(n => normalize(n) === needle);
  if (custom) options.push(query.trim());
  const available = options.filter(name => !values.some(value => normalize(value) === normalize(name)));
  const full = values.length >= 20;
  function search(text) { setQuery(text); setIndex(0); }
  function pick(name) {
    if (name && !full) onChange([...values, kind + ':' + name]);
    search('');
  }
  return <fieldset className="space-y-2">
    <legend className="font-semibold">Favorite artists and genres</legend>
    <div className="flex gap-1 flex-wrap">
      {values.map(value => <button type="button" key={value} aria-label={'Remove ' + label(value)}
        className="rounded-full bg-black text-white px-2 py-1 break-all"
        onClick={() => onChange(values.filter(v => v !== value))}>{label(value)} ×</button>)}
    </div>
    {['artist', 'genre'].map(type => <button type="button" key={type} aria-pressed={kind === type}
      className="mr-3 capitalize aria-pressed:font-bold aria-pressed:underline"
      onClick={() => { setKind(type); search(''); }}>{type === 'genre' ? 'Genres' : 'Artists'}</button>)}
    <input value={query} maxLength={80} disabled={full} autoComplete="off"
      aria-label={'Search ' + kind + 's'} placeholder={'Search ' + kind + 's'}
      className="w-full rounded-xl border-2 border-black px-3 py-2"
      onChange={e => search(e.target.value)} onKeyDown={e => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Enter') { e.preventDefault(); pick(available[index]); }
        if (e.key === 'Escape') search('');
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const next = Math.max(0, Math.min(available.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1)));
          setIndex(next);
          e.currentTarget.nextElementSibling.children[next]?.scrollIntoView({ block: 'nearest' });
        }
      }} />
    <div className="max-h-28 overflow-auto">
      {!full && available.map((name, i) => <button type="button" key={name}
        className={'block w-full text-left rounded-lg px-2 py-1 ' + (index === i ? 'bg-gray-200' : '')}
        onClick={() => pick(name)}>{custom && name === query.trim() ? 'Add artist · ' : ''}{name}</button>)}
      {full ? '20 selected. Remove a choice to add another.' : !available.length && 'No more matches.'}
    </div>
    <span className="sr-only" aria-live="polite">{available[index]}</span>
  </fieldset>;
}
