import { ArrowLeft, Moon, Sun } from 'lucide-react';
import type { AppScreen } from '../types';
import type { ThemeMode } from '../utils/theme';

interface TopBarProps {
  screen: AppScreen;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onGoHome: () => void;
}

const SCREEN_TITLES: Record<AppScreen, string> = {
  home: '',
  photos: 'Photos — Crop & Combine',
  decals: 'Hot Wheels Decal Sheet',
};

export function TopBar({ screen, theme, onToggleTheme, onGoHome }: TopBarProps) {
  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          id="nav-brand-home"
          type="button"
          className="brand-btn"
          onClick={onGoHome}
          title="Return to KirbyShop Home"
        >
          <img src="./icon-192.png" alt="KirbyShop" className="brand-icon" />
          <div>
            <span className="brand-name">KirbyShop</span>
            <span className="brand-sub">Photo &amp; Decal Studio</span>
          </div>
        </button>

        {screen !== 'home' && (
          <>
            <span className="topbar-divider" aria-hidden="true" />
            <span className="topbar-title">{SCREEN_TITLES[screen]}</span>
          </>
        )}
      </div>

      <div className="topbar-right">
        <button
          id="theme-toggle-btn"
          type="button"
          className="btn btn-sm"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        >
          {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          {theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
        </button>

        {screen !== 'home' && (
          <button
            id="nav-back-home"
            type="button"
            className="btn"
            onClick={onGoHome}
          >
            <ArrowLeft size={19} />
            Home
          </button>
        )}
      </div>
    </header>
  );
}
