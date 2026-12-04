import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import { useToast } from '../components/ui/ToastProvider';
import { repositories } from '../data/repositories';
import { firebaseAuth, googleAuthProvider } from '../lib/firebase';
import { runFullCloudSync, type CloudSyncSummary } from '../sync/cloudSyncClient';
import { useOnlineStatus } from '../sync/useOnlineStatus';

export interface CloudAccountInfo {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string | null;
}

interface CloudAuthContextValue {
  cloudUser: CloudAccountInfo | null;
  authLoading: boolean;
  syncing: boolean;
  lastSyncedAt: string | null;
  syncError: string | null;
  signInWithGoogle: () => Promise<CloudSyncSummary | null>;
  signOutCloud: () => Promise<void>;
  syncNow: (silent?: boolean) => Promise<CloudSyncSummary | null>;
  getIdToken: () => Promise<string> | null;
}

const CloudAuthContext = createContext<CloudAuthContextValue | null>(null);

export const CloudAuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { showToast } = useToast();
  const isOnline = useOnlineStatus();

  const firebaseUserRef = useRef<FirebaseUser | null>(null);
  const syncingRef = useRef(false);
  const previousOnlineRef = useRef(isOnline);

  const [cloudUser, setCloudUser] = useState<CloudAccountInfo | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const executeSync = useCallback(
    async (user: FirebaseUser, silent = false): Promise<CloudSyncSummary | null> => {
      if (syncingRef.current) return null;
      syncingRef.current = true;
      setSyncing(true);
      setSyncError(null);
      try {
        const settings = await repositories.settings.get();
        const actorUserId = settings.session?.userId;
        // Token obtido dinamicamente em memória — nunca salvo em localStorage
        const summary = await runFullCloudSync(
          () => user.getIdToken(),
          undefined,
          actorUserId
        );
        setLastSyncedAt(summary.syncedAt);
        if (!silent) {
          if (summary.conflictsDetected > 0) {
            showToast(
              `Sincronização concluída com ${summary.conflictsDetected} conflito(s) aguardando revisão.`,
              'info'
            );
          } else {
            const detailParts: string[] = [];
            if (summary.pushedOperations > 0) {
              detailParts.push(`${summary.pushedOperations} enviada(s)`);
            }
            if (summary.pulledRecords > 0) {
              detailParts.push(`${summary.pulledRecords} atualizada(s)`);
            }
            const suffix = detailParts.length > 0 ? ` (${detailParts.join(', ')})` : '';
            showToast(`Sincronização em nuvem concluída${suffix}.`, 'success');
          }
        }
        return summary;
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Não foi possível sincronizar neste momento.';
        setSyncError(message);
        if (!silent) {
          showToast(message, 'error');
        }
        return null;
      } finally {
        syncingRef.current = false;
        setSyncing(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(firebaseAuth, (user) => {
      firebaseUserRef.current = user;
      if (user) {
        setCloudUser({
          uid: user.uid,
          email: user.email ?? '',
          displayName: user.displayName ?? user.email ?? 'Conta Google',
          photoURL: user.photoURL ?? null,
        });
      } else {
        setCloudUser(null);
        setSyncError(null);
      }
      setAuthLoading(false);
    });
    return () => unsubscribe();
  }, []);

  // Sincronização automática silenciosa ao recuperar conectividade estando autenticado
  useEffect(() => {
    const cameBackOnline = !previousOnlineRef.current && isOnline;
    previousOnlineRef.current = isOnline;
    if (cameBackOnline && firebaseUserRef.current) {
      void executeSync(firebaseUserRef.current, true);
    }
  }, [isOnline, executeSync]);

  const signInWithGoogle = useCallback(async (): Promise<CloudSyncSummary | null> => {
    setSyncError(null);
    try {
      const credential = await signInWithPopup(firebaseAuth, googleAuthProvider);
      firebaseUserRef.current = credential.user;
      setCloudUser({
        uid: credential.user.uid,
        email: credential.user.email ?? '',
        displayName:
          credential.user.displayName ?? credential.user.email ?? 'Conta Google',
        photoURL: credential.user.photoURL ?? null,
      });
      return await executeSync(credential.user, false);
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return null;
      }
      const message = 'Não foi possível concluir o login com a conta Google.';
      setSyncError(message);
      showToast(message, 'error');
      return null;
    }
  }, [executeSync, showToast]);

  const signOutCloud = useCallback(async (): Promise<void> => {
    await signOut(firebaseAuth);
    firebaseUserRef.current = null;
    setCloudUser(null);
    setLastSyncedAt(null);
    setSyncError(null);
    showToast('Conta Google desconectada. Seus dados locais permanecem salvos no dispositivo.', 'info');
  }, [showToast]);

  const syncNow = useCallback(
    async (silent = false): Promise<CloudSyncSummary | null> => {
      if (!firebaseUserRef.current) {
        if (!silent) {
          showToast('Conecte sua conta Google para sincronizar os dados na nuvem.', 'info');
        }
        return null;
      }
      if (!navigator.onLine) {
        if (!silent) {
          showToast('Sem conexão no momento. As alterações serão enviadas quando voltar online.', 'info');
        }
        return null;
      }
      return executeSync(firebaseUserRef.current, silent);
    },
    [executeSync, showToast]
  );

  const getIdToken = useCallback((): Promise<string> | null => {
    if (!firebaseUserRef.current) return null;
    return firebaseUserRef.current.getIdToken();
  }, []);

  return (
    <CloudAuthContext.Provider
      value={{
        cloudUser,
        authLoading,
        syncing,
        lastSyncedAt,
        syncError,
        signInWithGoogle,
        signOutCloud,
        syncNow,
        getIdToken,
      }}
    >
      {children}
    </CloudAuthContext.Provider>
  );
};

export function useCloudAuth(): CloudAuthContextValue {
  const ctx = useContext(CloudAuthContext);
  if (!ctx) {
    throw new Error('useCloudAuth deve ser usado dentro de CloudAuthProvider.');
  }
  return ctx;
}
