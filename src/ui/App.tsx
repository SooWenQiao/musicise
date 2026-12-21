import { useEffect, useState } from 'react';
import { Icon } from './components/Icon';
import { useRoute, type Route } from './router';
import { HomePage } from './pages/HomePage';
import { CreatePage } from './pages/CreatePage';
import { StudioPage } from './pages/StudioPage';
import { LibraryPage } from './pages/LibraryPage';
import { ComingSoonPage } from './pages/ComingSoonPage';
import { SettingsPage } from './pages/SettingsPage';
import { ExercisePage } from './pages/ExercisePage';
import { ToastContext } from './toast';
import { navigate } from './router';
import { persistenceMode } from '../library/db';

const NAV: Array<{ route: Route['name']; label: string; icon: string; href: string; soon?: boolean }> = [
  { route: 'home', label: 'Home', icon: 'home', href: '#home' },
  { route: 'create', label: 'Create', icon: 'mic', href: '#create' },
  { route: 'studio', label: 'Studio', icon: 'studio', href: '#studio' },
  { route: 'library', label: 'Library', icon: 'library', href: '#library' },
  { route: 'play', label: 'Play', icon: 'game', href: '#play', soon: true },
  { route: 'exercise', label: 'Exercise', icon: 'exercise', href: '#exercise' },
  { route: 'settings', label: 'Settings', icon: 'settings', href: '#settings' },
];

export function App() {
  const route = useRoute();
  const [toast, setToast] = useState<string | null>(null);
  const [memoryOnly, setMemoryOnly] = useState(false);
  useEffect(() => {
    persistenceMode().then((m) => setMemoryOnly(m === 'memory'));
    // Route in-app links ourselves so navigation also works in frames that
    // ignore hash changes.
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest?.('a[href^="#"]');
      if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey) return;
      e.preventDefault();
      navigate(a.getAttribute('href')!);
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  return (
    <ToastContext.Provider value={setToast}>
      <div className="shell">
        <nav className="sidebar" aria-label="Main">
          <div className="brand">
            <div className="brand-mark">
              <Icon name="sparkle" size={18} />
            </div>
            Musicise
          </div>
          {NAV.map((n) => (
            <a key={n.route} href={n.href} className={`nav-item ${route.name === n.route ? 'active' : ''}`} aria-current={route.name === n.route ? 'page' : undefined}>
              <Icon name={n.icon} />
              {n.label}
              {n.soon && <span className="soon">Soon</span>}
            </a>
          ))}
          <div className="nav-spacer" />
          <p className="faint" style={{ fontSize: 12, padding: '0 12px' }}>
            Everything stays on this device.
          </p>
        </nav>
        <main className="main">
          {memoryOnly && (
            <div className="notice" style={{ borderRadius: 0, textAlign: 'center' }}>
              Saving is off in this view, so your songs last until you close the page.
            </div>
          )}
          {renderRoute(route)}
        </main>
      </div>
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </ToastContext.Provider>
  );
}

function renderRoute(route: Route) {
  switch (route.name) {
    case 'home':
      return <HomePage />;
    case 'create':
      return <CreatePage key={route.id ?? 'create'} autoSample={route.id === 'sample'} />;
    case 'studio':
      return <StudioPage key={route.id ?? 'none'} id={route.id} />;
    case 'library':
      return <LibraryPage />;
    case 'play':
      return <ComingSoonPage kind="play" />;
    case 'exercise':
      return <ExercisePage key={route.id ?? 'exercise'} quickStart={route.id === 'quick'} />;
    case 'settings':
      return <SettingsPage />;
  }
}
