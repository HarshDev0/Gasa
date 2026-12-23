import { act, create } from 'react-test-renderer';
import { expect, test, vi } from 'vitest';
import useYouTube from '../src/useYouTube';

test('restores without autoplay, plays, seeks and only advances once', async () => {
  let instance, playback, tree;
  const advance = vi.fn();
  const start = vi.fn();
  vi.useFakeTimers();
  vi.stubGlobal('document', { createElement: () => ({}) });
  vi.stubGlobal('window', {
    location: { origin: 'http://localhost:5173' },
    YT: {
      PlayerState: { PLAYING: 1, ENDED: 0, BUFFERING: 3 },
      Player: class {
        constructor(_, config) {
          instance = this;
          this.events = config.events;
          this.events.onReady({ target: this });
        }
        playVideo = vi.fn();
        seekTo = vi.fn();
        getDuration = () => 120;
        getCurrentTime = () => 3;
        destroy = vi.fn();
      },
    },
  });
  function Player({ song }) {
    playback = useYouTube(song, advance, start);
    return <div ref={playback.host} />;
  }
  try {
    await act(async () => {
      tree = create(<Player song={{ id: 'a', cued: true }} />, {
        createNodeMock: () => ({ appendChild() {}, replaceChildren() {} }),
      });
    });
    expect(instance.playVideo).not.toHaveBeenCalled();
    playback.onTogglePlay();
    expect(instance.playVideo).toHaveBeenCalledOnce();
    act(() => {
      instance.events.onStateChange({ data: 1 });
      vi.advanceTimersByTime(500);
    });
    expect(start).toHaveBeenCalledOnce();
    playback.onSeek(0.5);
    expect(instance.seekTo).toHaveBeenCalledWith(60, true);
    act(() => {
      instance.events.onStateChange({ data: 0 });
      instance.events.onStateChange({ data: 0 });
    });
    expect(advance).toHaveBeenCalledOnce();
    const first = instance;
    await act(async () => tree.update(<Player song={{ id: 'b' }} />));
    expect(first.destroy).toHaveBeenCalledOnce();
    expect(instance.playVideo).toHaveBeenCalledOnce();
    first.events.onStateChange({ data: 0 });
    expect(advance).toHaveBeenCalledOnce();
  } finally {
    act(() => tree?.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
