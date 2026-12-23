import { useLayoutEffect, useRef, useState } from 'react';

let api;
function loadYouTube() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!api) {
    api = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      window.onYouTubeIframeAPIReady = () => resolve(window.YT);
      script.onerror = () => {
        api = null;
        script.remove();
        reject(new Error('YouTube failed to load'));
      };
      document.head.appendChild(script);
    });
  }
  return api;
}

export default function useYouTube(song, onEnded, onStart, onUnavailable) {
  const host = useRef(null);
  const player = useRef(null);
  const started = useRef(onStart);
  useLayoutEffect(() => { started.current = onStart; }, [onStart]);
  const advance = useRef(onEnded);
  const unavailable = useRef(onUnavailable);
  useLayoutEffect(() => { unavailable.current = onUnavailable; }, [onUnavailable]);
  const [isPlaying, setPlaying] = useState(false);
  const [isLoading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState('');

  useLayoutEffect(() => { advance.current = onEnded; }, [onEnded]);
  useLayoutEffect(() => {
    if (!song) {
      setPlaying(false); setLoading(false); setProgress(0); setDuration(0); setError('');
      return;
    }
    let disposed = false;
    let ended = false;
    let instance, timer;
    const container = host.current;
    setPlaying(false);
    setLoading(true);
    setError('');
    setProgress(0);
    setDuration(0);

    function fail(event) {
      if (disposed || ended) return;
      ended = true;
      setLoading(false);
      setPlaying(false);
      setError('YouTube could not play this video. Try another track.');
      if ([100, 101, 150].includes(event?.data)) unavailable.current?.();
    }

    loadYouTube().then(YT => {
      if (disposed) return;
      const mount = document.createElement('div');
      container.appendChild(mount);
      instance = new YT.Player(mount, {
        width: '100%', height: '100%', videoId: song.id,
        playerVars: { origin: window.location.origin, playsinline: 1, controls: 1 },
        events: {
          onReady({ target }) {
            if (disposed) return;
            player.current = target;
            setLoading(false);
            timer = setInterval(() => {
              setProgress(target.getCurrentTime() || 0);
              setDuration(target.getDuration() || 0);
            }, 500);
            if (!song.cued) target.playVideo();
          },
          onStateChange({ data }) {
            if (disposed) return;
            const state = YT.PlayerState;
            setPlaying(data === state.PLAYING);
            setLoading(data === state.BUFFERING);
            if (data === state.PLAYING) {
              started.current?.();
              ended = false;
              setError('');
            }
            if (data === state.ENDED && !ended) {
              ended = true;
              advance.current();
            }
          },
          onAutoplayBlocked() {
            if (disposed) return;
            setLoading(false);
            setPlaying(false);
            setError('Press Play to start this song.');
          },
          onError: fail,
        },
      });
    }).catch(fail);

    return () => {
      disposed = true;
      clearInterval(timer);
      player.current = null;
      instance?.destroy();
      container.replaceChildren();
    };
  }, [song]);

  return {
    host, isPlaying, isLoading, progress, duration, error,
    onTogglePlay() {
      if (isPlaying) player.current?.pauseVideo();
      else player.current?.playVideo();
    },
    onSeek(fraction) {
      player.current?.seekTo(duration * fraction, true);
    },
  };
}
