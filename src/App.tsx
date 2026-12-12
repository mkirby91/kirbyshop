import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppScreen } from './types';
import { applyTheme, getStoredTheme, type ThemeMode } from './utils/theme';
import { TopBar } from './components/TopBar';
import { HomeScreen } from './components/HomeScreen';
import { PhotoStudio } from './components/PhotoStudio';
import { DecalStudio } from './components/DecalStudio';
import { BuildFooter } from './components/BuildFooter';
import { ToastContainer, type ToastMessage } from './components/Toast';

export function App() {
  const [screen, setScreen] = useState<AppScreen>('home');
  const [theme, setTheme] = useState<ThemeMode>(() => getStoredTheme());
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const nextToastId = useRef(1);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const showToast = useCallback((text: string, tone: 'info' | 'success' | 'error' = 'info') => {
    const id = nextToastId.current++;
    setToasts((prev) => [...prev.slice(-2), { id, text, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const navigateTo = useCallback((next: AppScreen) => {
    setScreen(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  return (
    <>
      <TopBar
        screen={screen}
        theme={theme}
        onToggleTheme={toggleTheme}
        onGoHome={() => navigateTo('home')}
      />

      {screen === 'home' && <HomeScreen onNavigate={navigateTo} />}
      {screen === 'photos' && <PhotoStudio onToast={showToast} />}
      {screen === 'decals' && <DecalStudio onToast={showToast} />}

      <BuildFooter onToast={showToast} />
      <ToastContainer toasts={toasts} />
    </>
  );
}

export default App;
