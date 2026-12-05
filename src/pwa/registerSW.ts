import { useEffect, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

export interface PWAUpdateState {
  needRefresh: boolean;
  offlineReady: boolean;
  registrationError: string | null;
  applyUpdate: () => Promise<void>;
  dismiss: () => void;
}

export type ManualUpdateCheckResult =
  | { status: 'updated' }
  | { status: 'up_to_date' }
  | { status: 'offline' }
  | { status: 'unsupported' };

const SW_UPDATE_INTERVAL_MS = 30 * 60 * 1000;

/**
 * Checks for a new Service Worker build on demand and activates it safely without
 * clearing IndexedDB/local data.
 */
export async function checkForAppUpdate(): Promise<ManualUpdateCheckResult> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return { status: 'unsupported' };
  }
  if (!navigator.onLine) {
    return { status: 'offline' };
  }

  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    if (registrations.length === 0) {
      return { status: 'up_to_date' };
    }

    for (const reg of registrations) {
      await reg.update();

      const waitingWorker = reg.waiting;
      if (waitingWorker) {
        waitingWorker.postMessage({ type: 'SKIP_WAITING' });
        window.setTimeout(() => window.location.reload(), 300);
        return { status: 'updated' };
      }

      const installingWorker = reg.installing;
      if (installingWorker) {
        const activated = await new Promise<boolean>((resolve) => {
          const timeout = window.setTimeout(() => resolve(false), 6000);
          installingWorker.addEventListener('statechange', () => {
            if (installingWorker.state === 'installed' && navigator.serviceWorker.controller) {
              window.clearTimeout(timeout);
              installingWorker.postMessage({ type: 'SKIP_WAITING' });
              resolve(true);
            }
          });
        });
        if (activated) {
          window.setTimeout(() => window.location.reload(), 300);
          return { status: 'updated' };
        }
      }
    }

    return { status: 'up_to_date' };
  } catch {
    return { status: 'up_to_date' };
  }
}

export function useServiceWorkerRegistration(): PWAUpdateState {
  const [needRefresh, setNeedRefresh] = useState(false);
  const [offlineReady, setOfflineReady] = useState(false);
  const [registrationError, setRegistrationError] = useState<string | null>(null);
  const [updateFn, setUpdateFn] = useState<((reloadPage?: boolean) => Promise<void>) | null>(
    null
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }

    let intervalId: number | null = null;
    let activeReg: ServiceWorkerRegistration | undefined;

    const triggerUpdateCheck = () => {
      if (activeReg && navigator.onLine) {
        void activeReg.update().catch(() => {
          // Ignore transient offline/preview update check failures
        });
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        triggerUpdateCheck();
      }
    };

    try {
      const updateSW = registerSW({
        immediate: true,
        onRegisteredSW(_swUrl, registration) {
          activeReg = registration;
          if (registration) {
            intervalId = window.setInterval(triggerUpdateCheck, SW_UPDATE_INTERVAL_MS);
            window.addEventListener('online', triggerUpdateCheck);
            document.addEventListener('visibilitychange', handleVisibility);
          }
        },
        onNeedRefresh() {
          setNeedRefresh(true);
        },
        onOfflineReady() {
          setOfflineReady(true);
        },
        onRegisterError(err: unknown) {
          const message =
            err instanceof Error
              ? err.message
              : 'Service Worker não pôde ser registrado neste ambiente.';
          setRegistrationError(message);
        },
      });
      setUpdateFn(() => updateSW);
    } catch (err) {
      setRegistrationError(
        err instanceof Error
          ? err.message
          : 'Service Worker indisponível no preview atual.'
      );
    }

    return () => {
      if (intervalId !== null) {
        window.clearInterval(intervalId);
      }
      window.removeEventListener('online', triggerUpdateCheck);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  const applyUpdate = async () => {
    if (updateFn) {
      await updateFn(true);
    }
    setNeedRefresh(false);
  };

  const dismiss = () => {
    setNeedRefresh(false);
    setOfflineReady(false);
  };

  return {
    needRefresh,
    offlineReady,
    registrationError,
    applyUpdate,
    dismiss,
  };
}
