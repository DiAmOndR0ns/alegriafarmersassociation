const CHUNK_RELOAD_STORAGE_KEY = 'fams_chunk_reload_at';
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

const CHUNK_ERROR_PATTERNS = [
  /failed to fetch dynamically imported module/i,
  /importing a module script failed/i,
  /error loading dynamically imported module/i,
  /unable to preload css/i,
  /loading chunk [\w-]+ failed/i,
  /chunkloaderror/i,
];

export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  const message =
    typeof error === 'string'
      ? error
      : error instanceof Error
        ? `${error.name} ${error.message}`
        : typeof error === 'object' && 'message' in error
          ? String((error as { message?: unknown }).message ?? '')
          : String(error);

  return CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(message));
}

export async function clearBrowserAppCaches(options?: { unregisterServiceWorkers?: boolean }): Promise<void> {
  if (typeof window === 'undefined') return;

  try {
    if ('caches' in window && typeof window.caches?.keys === 'function') {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((key) => window.caches.delete(key)));
    }
  } catch {
    // Ignore storage access restrictions
  }

  try {
    if ('serviceWorker' in navigator && typeof navigator.serviceWorker?.getRegistrations === 'function') {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        registrations.map((registration) =>
          options?.unregisterServiceWorkers ? registration.unregister() : registration.update()
        )
      );
    }
  } catch {
    // Ignore SW update/unregister failures
  }
}

export async function attemptChunkErrorRecovery(
  error: unknown,
  nowMs: number = Date.now(),
  reloadFn: () => void = () => window.location.reload()
): Promise<boolean> {
  if (!isChunkLoadError(error)) return false;

  try {
    const lastAttemptRaw = sessionStorage.getItem(CHUNK_RELOAD_STORAGE_KEY);
    const lastAttempt = lastAttemptRaw ? Number(lastAttemptRaw) : 0;
    if (Number.isFinite(lastAttempt) && lastAttempt > 0 && nowMs - lastAttempt < CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }
    sessionStorage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(nowMs));
  } catch {
    // Proceed even if sessionStorage is restricted
  }

  await clearBrowserAppCaches({ unregisterServiceWorkers: false });
  reloadFn();
  return true;
}
