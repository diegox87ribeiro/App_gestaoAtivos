import { useEffect, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

export interface PWAUpdateState {
  needRefresh: boolean;
  offlineReady: boolean;
  registrationError: string | null;
  applyUpdate: () => Promise<void>;
  dismiss: () => void;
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

    try {
      const updateSW = registerSW({
        immediate: true,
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
