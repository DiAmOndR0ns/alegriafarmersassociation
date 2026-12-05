import { beforeEach, describe, expect, it, vi } from 'vitest';
import { attemptChunkErrorRecovery, isChunkLoadError } from './chunkRecovery';

describe('chunkRecovery', () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => store.clear(),
    });
  });

  it('identifies Vite and browser dynamic import chunk failures', () => {
    expect(
      isChunkLoadError(
        new TypeError(
          'Failed to fetch dynamically imported module: https://alegriafarmersassociation.vercel.app/assets/GuestPortal-CIIJ5ezf.js'
        )
      )
    ).toBe(true);
    expect(isChunkLoadError(new Error('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError(new Error('Unable to preload CSS for /assets/index.css'))).toBe(true);
    expect(isChunkLoadError(new Error('Cannot read properties of undefined'))).toBe(false);
  });

  it('reloads once on a chunk load error and guards against infinite reload loops', async () => {
    const reload = vi.fn();
    const err = new TypeError(
      'Failed to fetch dynamically imported module: https://alegriafarmersassociation.vercel.app/assets/GuestPortal-CIIJ5ezf.js'
    );

    const first = await attemptChunkErrorRecovery(err, 100_000, reload);
    expect(first).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);

    // Within 15s cooldown: do not trigger an infinite reload loop
    const second = await attemptChunkErrorRecovery(err, 105_000, reload);
    expect(second).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);

    // After 15s cooldown: recovery is permitted again for a later deployment
    const third = await attemptChunkErrorRecovery(err, 120_000, reload);
    expect(third).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('ignores non-chunk runtime errors', async () => {
    const reload = vi.fn();
    const result = await attemptChunkErrorRecovery(new Error('Unexpected token'), 100_000, reload);
    expect(result).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
