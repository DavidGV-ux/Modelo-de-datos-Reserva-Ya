const RETURN_URL_KEY = 'reservaya:return-url';
const RETURN_URL_MAX_AGE_MS = 30 * 60 * 1000;

/** Guarda la ruta interna a la que volver tras iniciar sesión o registrarse. */
export function saveReturnUrl(url: string, storage = browserStorage()): void {
  if (!storage || !isInternalUrl(url)) return;
  storage.setItem(RETURN_URL_KEY, JSON.stringify({ url, savedAt: Date.now() }));
}

/** Lee y consume una sola vez la ruta guardada; expira a los 30 minutos. */
export function takeReturnUrl(storage = browserStorage()): string | null {
  if (!storage) return null;
  const raw = storage.getItem(RETURN_URL_KEY);
  storage.removeItem(RETURN_URL_KEY);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as { url?: string; savedAt?: number };
    if (!value.url || !isInternalUrl(value.url)) return null;
    if (typeof value.savedAt !== 'number' || Date.now() - value.savedAt > RETURN_URL_MAX_AGE_MS) {
      return null;
    }
    return value.url;
  } catch {
    return null;
  }
}

function browserStorage(): Storage | null {
  return typeof window === 'undefined' ? null : window.sessionStorage;
}

function isInternalUrl(url: string): boolean {
  return url.startsWith('/') && !url.startsWith('//');
}
