import { useCallback, useRef, useState } from 'react';
import type { AppScreen } from './types';
import { TopBar } from './components/TopBar';
import { HomeScreen } from './components/HomeScreen';
import { CropPhotoTool } from './components/CropPhotoTool';
import { CombinePhotosTool } from './components/CombinePhotosTool';
import { DecalStudio } from './components/DecalStudio';
import { ToastContainer, type ToastMessage } from './components/Toast';

export function App() {
  const [screen, setScreen] = useState<AppScreen>('home');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const nextToastId = useRef(1);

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
      <TopBar screen={screen} onGoHome={() => navigateTo('home')} />

      {screen === 'home' && <HomeScreen onNavigate={navigateTo} />}
      {screen === 'crop' && <CropPhotoTool onToast={showToast} />}
      {screen === 'combine' && <CombinePhotosTool onToast={showToast} />}
      {screen === 'decals' && <DecalStudio onToast={showToast} />}

      <ToastContainer toasts={toasts} />
    </>
  );
}

export default App;
