import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

const KEY = 'talk-to-data.appearance';

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#192123' : '#f7f7f2');
}

export default function AppearanceSwitch() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme);
  useEffect(() => {
    function sync(event) {
      if (event.key !== KEY) return;
      const next = event.newValue === 'light' ? 'light' : 'dark';
      applyTheme(next);
      setTheme(next);
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  function choose(next) {
    applyTheme(next);
    setTheme(next);
    try { localStorage.setItem(KEY, next); } catch { /* The current tab can still switch appearance. */ }
  }
  return <div className="appearance-switch" aria-label="Appearance" role="group" data-active={theme}>
    <button aria-label="Light appearance" title="Light appearance" aria-pressed={theme === 'light'} onClick={() => choose('light')}><Sun size={15}/></button>
    <button aria-label="Dark appearance" title="Dark appearance" aria-pressed={theme === 'dark'} onClick={() => choose('dark')}><Moon size={15}/></button>
  </div>;
}
