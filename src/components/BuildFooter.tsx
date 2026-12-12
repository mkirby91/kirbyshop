import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  BUILD_INFO,
  checkForAppUpdate,
  formatBuildTimestamp,
} from '../utils/buildInfo';

interface BuildFooterProps {
  onToast: (text: string, tone?: 'info' | 'success' | 'error') => void;
}

export function BuildFooter({ onToast }: BuildFooterProps) {
  const [checking, setChecking] = useState(false);

  const handleCheckUpdate = async () => {
    setChecking(true);
    try {
      const result = await checkForAppUpdate();
      if (result === 'updating') {
        onToast('New KirbyShop version found — reloading now...', 'success');
      } else if (result === 'up-to-date') {
        onToast(`You are on the latest build (${BUILD_INFO.gitSha}).`, 'info');
      } else {
        window.location.reload();
      }
    } finally {
      setChecking(false);
    }
  };

  return (
    <footer className="build-footer" aria-label="Build Information">
      <span
        id="build-version-tag"
        title={`Version ${BUILD_INFO.version} • Commit ${BUILD_INFO.gitSha} • Built ${BUILD_INFO.buildTimeIso}`}
      >
        KirbyShop v{BUILD_INFO.version} · {BUILD_INFO.gitSha} · Built{' '}
        {formatBuildTimestamp(BUILD_INFO.buildTimeIso)}
      </span>
      <span className="build-footer-sep" aria-hidden="true">
        |
      </span>
      <button
        id="build-check-update-btn"
        type="button"
        className="build-update-link"
        disabled={checking}
        onClick={handleCheckUpdate}
      >
        <RefreshCw size={13} className={checking ? 'spin-icon' : ''} />
        {checking ? 'Checking...' : 'Check for update'}
      </button>
    </footer>
  );
}
