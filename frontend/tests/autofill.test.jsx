import { act, create } from 'react-test-renderer';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import usePlaybackQueue from '../src/usePlaybackQueue';
import useYouTube from '../src/useYouTube';

vi.mock('../src/useLibrary', () => ({ resolveTracks: async ids => ids.map(id => ({ id })) }));
vi.mock('../src/api', () => ({ apiFetch: vi.fn() }));

const songs = (...ids) => ids.map(id => ({ id }));
const eight = songs('a', 'b', 'c', 'd', 'e', 'f', 'g', 'h');
let queue, recommend, library, tree, iframe, playback;
function Harness({ account, load }) {
  queue = usePlaybackQueue(account, load);
  playback = useYouTube(queue.currentSong, queue.ended, queue.started, queue.unavailable);
  return <div ref={playback.host} />;
}
const component = key => <Harness key={key} account={library} load={recommend} />;
const wait = (ms = 800) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const ids = () => queue.queue.map(row => row.id);
const play = () => act(() => queue.playSong({ id: 'seed' }));
const account = () => ({ data: { queue: null }, queue: vi.fn().mockResolvedValue(true), record: vi.fn(), skip: vi.fn(), setError: vi.fn() });

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal('document', { createElement: () => ({}) });
  vi.stubGlobal('window', { location: { origin: 'http://localhost' }, YT: {
    PlayerState: { PLAYING: 1, BUFFERING: 3, ENDED: 0, PAUSED: 2 },
    Player: class {
      constructor(node, config) {
        iframe = this;
        this.events = config.events;
        this.events.onReady({ target: this });
      }
      playVideo = vi.fn(() => this.events.onStateChange({ data: 1 }));
      pauseVideo = vi.fn(() => this.events.onStateChange({ data: 2 }));
      getCurrentTime = () => 3;
      getDuration = () => 100;
      destroy = vi.fn();
    },
  } });
  library = account();
  recommend = vi.fn().mockResolvedValue(eight);
  await act(async () => {
    tree = create(component('first'), { createNodeMock: () => ({ appendChild() {}, replaceChildren() {} }) });
  });
});
afterEach(() => {
  act(() => tree.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('starts empty, fills once and ignores progress updates and pause', async () => {
  play();
  await wait(10);
  const first = iframe;
  act(() => playback.onTogglePlay());
  await wait(9000);
  expect(ids()).toEqual(['seed', ...'abcdefgh']);
  expect(recommend).toHaveBeenCalledOnce();
  expect(playback.isPlaying).toBe(false);
  expect(iframe).toBe(first);
  expect(first.playVideo).toHaveBeenCalledOnce();
  expect(library.queue).toHaveBeenLastCalledWith(ids(), 0, true);
});

test('keeps manual entries, including intentional repeats, ahead of distinct suggestions', async () => {
  act(() => {
    queue.addManual({ id: 'b' });
    queue.addManual({ id: 'b' });
    queue.addManual({ id: 'a' });
  });
  recommend.mockResolvedValue(songs('seed', 'b', 'c', 'c', 'd', 'e', 'f', 'g'));
  play();
  await wait();
  expect(ids()).toEqual(['seed', 'b', 'b', 'a', 'c', 'd', 'e', 'f', 'g']);
});

test('five upcoming needs no fill; rapid Next below three coalesces and appends', async () => {
  act(() => queue.playSong({ id: 's' }, songs('s', '1', '2', '3', '4', '5')));
  await wait();
  act(() => { queue.next(); queue.next(); });
  await wait();
  expect(recommend).not.toHaveBeenCalled();
  act(() => { queue.next(); queue.next(); });
  await wait();
  expect(queue.currentSong.id).toBe('4');
  expect(ids()).toEqual(['s', ...'12345abcdefg']);
  expect(recommend).toHaveBeenCalledOnce();
  expect(recommend.mock.calls[0][0].seed).toBe('4');
});

test('captured refill cannot overwrite a newer manual order', async () => {
  let finish;
  recommend.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  play();
  await wait();
  act(() => queue.editQueue([...queue.queue, ...songs('x', 'y', 'z')]));
  await act(async () => finish(eight));
  expect(recommend.mock.calls[0][0].signal.aborted).toBe(true);
  expect(ids()).toEqual(['seed', 'x', 'y', 'z']);
});

test('network errors stop until an explicit retry', async () => {
  recommend.mockRejectedValueOnce(new Error('offline'));
  play();
  await wait(20000);
  expect(queue.queueMessage).toMatch(/retry/);
  expect(recommend).toHaveBeenCalledOnce();
  act(() => queue.extend());
  await wait();
  expect(ids()).toHaveLength(9);
  expect(queue.queueMessage).toBe('');
});

test('preference and explicit refresh keep manual rows and do not restart the player', async () => {
  act(() => queue.addManual({ id: 'manual' }));
  play();
  await wait();
  const first = iframe;
  recommend = vi.fn().mockResolvedValueOnce(songs('fresh')).mockResolvedValueOnce(songs('newer'));
  await act(async () => tree.update(component('first')));
  await wait();
  expect(ids().slice(0, 3)).toEqual(['seed', 'manual', 'fresh']);
  act(() => queue.refresh());
  await wait();
  expect(ids().slice(0, 3)).toEqual(['seed', 'manual', 'newer']);
  expect(iframe).toBe(first);
  expect(recommend).toHaveBeenCalledTimes(2);
});

test('a rejected persistence comparison never publishes a stale refill', async () => {
  play();
  library.queue.mockResolvedValueOnce(undefined);
  await wait();
  expect(ids()).toEqual(['seed']);
  expect(queue.filling).toBe(false);
  expect(recommend).toHaveBeenCalledOnce();
});

test('ending with autoplay off never advances when pending results arrive', async () => {
  play();
  await wait(10);
  act(() => queue.toggleAutoplay());
  act(() => iframe.events.onStateChange({ data: 0 }));
  await wait();
  expect(queue.position).toBe(0);
  expect(ids()).toHaveLength(9);
});

test('switching accounts aborts an old fill and restores the saved occurrence without autoplay', async () => {
  let finish;
  recommend.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  play();
  await wait();
  library = account();
  library.data.queue = { tracks: ['x', 'y', 'x', ...'12345'], current_id: 'x', current_position: 2 };
  await act(async () => tree.update(component('second')));
  await act(async () => finish(eight));
  await wait();
  expect(queue.position).toBe(2);
  expect(ids()).toEqual(library.data.queue.tracks);
  expect(library.queue).not.toHaveBeenCalled();
  expect(iframe.playVideo).not.toHaveBeenCalled();
});

test('ended advances exactly once, autoplay off stops and manual Next still works', async () => {
  play();
  await wait();
  const first = iframe;
  await act(async () => {
    first.events.onStateChange({ data: 0 });
    first.events.onStateChange({ data: 0 });
  });
  expect(queue.position).toBe(1);
  act(() => queue.toggleAutoplay());
  act(() => iframe.events.onStateChange({ data: 0 }));
  expect(queue.position).toBe(1);
  act(() => queue.next());
  expect(queue.position).toBe(2);
});

test('waits for a single pending refill at the end and respects autoplay blocking', async () => {
  play();
  await wait(10);
  act(() => iframe.events.onStateChange({ data: 0 }));
  await wait();
  expect(queue.currentSong.id).toBe('a');
  expect(recommend).toHaveBeenCalledOnce();
  const blocked = iframe;
  act(() => blocked.events.onAutoplayBlocked());
  await wait(5000);
  expect(blocked.playVideo).toHaveBeenCalledOnce();
  expect(playback.isPlaying).toBe(false);
  expect(playback.error).toMatch(/Press Play/);
});

test('unavailable videos advance once and player errors do not force playback', async () => {
  play();
  await wait();
  const broken = iframe;
  await act(async () => {
    broken.events.onError({ data: 150 });
    broken.events.onStateChange({ data: 0 });
  });
  expect(queue.position).toBe(1);
  act(() => iframe.events.onError({ data: 5 }));
  expect(queue.position).toBe(1);
});
