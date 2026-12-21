import { useEffect, useState } from 'react';

/** Tiny hash router: no dependency needed for a handful of screens. */
export type Route =
  | { name: 'home' }
  | { name: 'create' }
  | { name: 'studio'; id?: string }
  | { name: 'library' }
  | { name: 'play' }
  | { name: 'exercise'; id?: string }
  | { name: 'settings' };

export function parseHash(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  switch (parts[0]) {
    case 'create':
      return { name: 'create' };
    case 'studio':
      return { name: 'studio', id: parts[1] };
    case 'library':
      return { name: 'library' };
    case 'play':
      return { name: 'play' };
    case 'exercise':
      return { name: 'exercise', id: parts[1] };
    case 'settings':
      return { name: 'settings' };
    default:
      return { name: 'home' };
  }
}

export function navigate(path: string) {
  window.location.hash = path.startsWith('#') ? path : `#/${path.replace(/^\//, '')}`;
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(window.location.hash));
  useEffect(() => {
    const on = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}
