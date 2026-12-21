import { useEffect, useState } from 'react';

/**
 * Tiny hash router using plain names (#create, #studio-<id>) so links work on
 * any static host and inside embedded frames that only pass simple hashes.
 * The old "#/create" form is still understood.
 */
export type Route =
  | { name: 'home' }
  | { name: 'create'; id?: string }
  | { name: 'studio'; id?: string }
  | { name: 'library' }
  | { name: 'play' }
  | { name: 'exercise'; id?: string }
  | { name: 'settings' };

const NAMES = ['create', 'studio', 'library', 'play', 'exercise', 'settings'] as const;

export function parseHash(hash: string): Route {
  const h = hash.replace(/^#\/?/, '');
  for (const n of NAMES) {
    if (h === n) return { name: n } as Route;
    if (h.startsWith(`${n}-`) || h.startsWith(`${n}/`)) {
      const id = h.slice(n.length + 1);
      if (n === 'studio' || n === 'exercise' || n === 'create') return { name: n, id: id || undefined };
      return { name: n } as Route;
    }
  }
  return { name: 'home' };
}

const EVENT = 'musicise:navigate';
let memoryHash = typeof window !== 'undefined' ? window.location.hash : '';

export function navigate(path: string) {
  const hash = path.startsWith('#') ? path : `#${path.replace(/^\//, '')}`;
  memoryHash = hash;
  try {
    window.location.hash = hash;
  } catch {
    /* some sandboxes refuse hash changes; the in-memory route still works */
  }
  window.dispatchEvent(new Event(EVENT));
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(window.location.hash || memoryHash));
  useEffect(() => {
    const onHash = () => {
      memoryHash = window.location.hash;
      setRoute(parseHash(memoryHash));
    };
    const onNav = () => setRoute(parseHash(memoryHash));
    window.addEventListener('hashchange', onHash);
    window.addEventListener(EVENT, onNav);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener(EVENT, onNav);
    };
  }, []);
  return route;
}
