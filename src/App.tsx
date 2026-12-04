import React from 'react';
import { BrowserRouter } from 'react-router-dom';
import { AuthProviderContext, useAuth } from './app/AuthContext';
import { CloudAuthProvider } from './app/CloudAuthContext';
import { AppRoutes } from './app/router';
import { LoadingState } from './components/ui/EmptyState';
import { ToastProvider } from './components/ui/ToastProvider';
import { AuthScreen } from './features/auth/AuthScreen';

const RootGate: React.FC = () => {
  const { loading, session } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] p-4">
        <LoadingState label="Inicializando banco local IMS (IndexedDB)..." />
      </div>
    );
  }

  if (!session) {
    return <AuthScreen />;
  }

  return <AppRoutes />;
};

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <CloudAuthProvider>
          <AuthProviderContext>
            <RootGate />
          </AuthProviderContext>
        </CloudAuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
