import { afterEach, describe, expect, it, vi } from 'vitest';
import { Connection } from '../src/lib/net/connection';
import { observeRanking } from '../src/lib/net/social';

const intent = { v: 1, mode: 'play', nickname: 'Jet', skin: 0 } as const;
function setup() {
  const status = vi.fn();
  const client = new Connection({ status, snapshot: vi.fn(), joined: vi.fn(), rtt: vi.fn() });
  vi.stubGlobal(
    'fetch',
    vi.fn(
      (_path: string, { signal }: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(Error('abort')));
        }),
    ),
  );
  return { client, status };
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
describe('transport cleanup', () => {
  it('aborts a slow admission and reports an actionable timeout', async () => {
    vi.useFakeTimers();
    const { client, status } = setup();
    const promise = client.open(intent);
    await vi.advanceTimersByTimeAsync(8000);
    await promise;
    expect(status).toHaveBeenLastCalledWith('offline', expect.stringContaining('too long'));
    client.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('ignores a late failure from a cancelled session', async () => {
    const { client, status } = setup();
    const first = client.open(intent);
    client.dispose();
    client.dispose();
    await first;
    expect(status).toHaveBeenCalledTimes(1);
    expect(status).toHaveBeenCalledWith('connecting');
  });
  it('handles a disconnected score service separately from matchmaking', async () => {
    const callback = vi.fn();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(Error('offline')));
    const controller = new AbortController();
    observeRanking(controller.signal, callback);
    await vi.waitFor(() => expect(callback).toHaveBeenCalledWith(null));
    controller.abort();
  });
});
