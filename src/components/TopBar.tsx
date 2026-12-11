import { ArrowLeft } from 'lucide-react';
import type { AppScreen } from '../types';

interface TopBarProps {
  screen: AppScreen;
  onGoHome: () => void;
}

const SCREEN_TITLES: Record<AppScreen, string> = {
  home: '',
  crop: 'Crop a Photo',
  combine: 'Combine Photos',
  decals: 'Hot Wheels Decal Sheet',
};

export function TopBar({ screen, onGoHome }: TopBarProps) {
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
