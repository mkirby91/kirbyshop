export interface BuildInfo {
  version: string;
  gitSha: string;
  buildTimeIso: string;
}

export const BUILD_INFO: BuildInfo = {
  version: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.1.0',
  gitSha: typeof __GIT_SHA__ !== 'undefined' ? __GIT_SHA__ : 'dev',
  buildTimeIso: typeof __BUILD_TIME__ !== 'undefined' ? __BUILD_TIME__ : new Date().toISOString(),
};

/**
 * Formats an ISO build timestamp into a short, readable local date/time string
 * (e.g., "Dec 11, 8:14 PM").
 */
export function formatBuildTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

let swRegistration: ServiceWorkerRegistration | null = null;

export function setSwRegistration(reg: ServiceWorkerRegistration | null): void {
  swRegistration = reg;
}

export type UpdateCheckOutcome = 'updating' | 'up-to-date' | 'unsupported';

/**
 * Forces the PWA Service Worker to check GitHub Pages for a newly deployed build right away.
 * If a new worker installs or is waiting, automatically reloads once it takes control.
 */
export async function checkForAppUpdate(): Promise<UpdateCheckOutcome> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return 'unsupported';
  }

  try {
    const reg = swRegistration ?? (await navigator.serviceWorker.getRegistration());
    if (!reg) {
      return 'unsupported';
    }

    let foundNew = Boolean(reg.waiting || reg.installing);
    const onUpdateFound = () => {
      foundNew = true;
    };
    reg.addEventListener('updatefound', onUpdateFound, { once: true });

    await reg.update();

    if (foundNew || reg.waiting || reg.installing) {
      const waitForControl = () => {
        window.location.reload();
      };
      navigator.serviceWorker.addEventListener('controllerchange', waitForControl, { once: true });
      if (reg.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
      // Safety reload fallback in case controller already switched silently
      setTimeout(() => window.location.reload(), 2500);
      return 'updating';
    }

    reg.removeEventListener('updatefound', onUpdateFound);
    return 'up-to-date';
  } catch {
    return 'unsupported';
  }
}
