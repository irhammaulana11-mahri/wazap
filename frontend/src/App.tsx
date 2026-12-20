import React, { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SocketProvider } from './context/SocketContext';
import { ToastProvider } from './context/ToastContext';
import { ConfirmProvider } from './context/ConfirmContext';
import { ThemeProvider } from './context/ThemeContext';
import { MainLayout } from './components/layout/MainLayout';

import { DashboardPage } from './pages/DashboardPage';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { PrivacyPage } from './pages/PrivacyPage';
import { LandingPage } from './pages/LandingPage';
import { NotFoundPage } from './pages/NotFoundPage';

// Platform Admin Modules (ADR-054)
import { platformSession } from './services/platformApi';
import { PlatformLayout } from './components/platform/PlatformLayout';

// Halaman besar dimuat saat dibutuhkan (AUD-004) agar bundle awal kecil.
const ConnectionsPage = lazy(() => import('./pages/ConnectionsPage').then((m) => ({ default: m.ConnectionsPage })));
const MediaPage = lazy(() => import('./pages/MediaPage').then((m) => ({ default: m.MediaPage })));
const SessionsPage = lazy(() => import('./pages/SessionsPage').then((m) => ({ default: m.SessionsPage })));
const MessagesPage = lazy(() => import('./pages/MessagesPage').then((m) => ({ default: m.MessagesPage })));
const WebhooksPage = lazy(() => import('./pages/WebhooksPage').then((m) => ({ default: m.WebhooksPage })));
const ApiKeysPage = lazy(() => import('./pages/ApiKeysPage').then((m) => ({ default: m.ApiKeysPage })));
const ContactsPage = lazy(() => import('./pages/ContactsPage').then((m) => ({ default: m.ContactsPage })));
const ChatsPage = lazy(() => import('./pages/ChatsPage').then((m) => ({ default: m.ChatsPage })));
const BlastPage = lazy(() => import('./pages/BlastPage').then((m) => ({ default: m.BlastPage })));
const UsagePage = lazy(() => import('./pages/UsagePage').then((m) => ({ default: m.UsagePage })));
const TeamPage = lazy(() => import('./pages/TeamPage').then((m) => ({ default: m.TeamPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const AuditLogsPage = lazy(() => import('./pages/AuditLogsPage').then((m) => ({ default: m.AuditLogsPage })));
const ProfilePage = lazy(() => import('./pages/ProfilePage').then((m) => ({ default: m.ProfilePage })));
const InviteAcceptPage = lazy(() => import('./pages/InviteAcceptPage').then((m) => ({ default: m.InviteAcceptPage })));
const JoinPage = lazy(() => import('./pages/JoinPage').then((m) => ({ default: m.JoinPage })));
const RestoreWorkspacePage = lazy(() => import('./pages/RestoreWorkspacePage').then((m) => ({ default: m.RestoreWorkspacePage })));
const PlatformLoginPage = lazy(() => import('./pages/platform/PlatformLoginPage').then((m) => ({ default: m.PlatformLoginPage })));
const PlatformWorkspacesPage = lazy(() => import('./pages/platform/PlatformWorkspacesPage').then((m) => ({ default: m.PlatformWorkspacesPage })));
const PlatformWorkspaceDetailPage = lazy(() => import('./pages/platform/PlatformWorkspaceDetailPage').then((m) => ({ default: m.PlatformWorkspaceDetailPage })));
const PlatformDefaultsPage = lazy(() => import('./pages/platform/PlatformDefaultsPage').then((m) => ({ default: m.PlatformDefaultsPage })));
const PlatformAuditPage = lazy(() => import('./pages/platform/PlatformAuditPage').then((m) => ({ default: m.PlatformAuditPage })));
const PlatformBackupPage = lazy(() => import('./pages/platform/PlatformBackupPage').then((m) => ({ default: m.PlatformBackupPage })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: true,
      retry: 1,
      staleTime: 3000,
    },
  },
});

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-slate-50 text-slate-500 text-sm">
        Memverifikasi sesi gateway...
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
};

const HomeEntry: React.FC = () => {
  const { isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-500 text-sm">
        Memverifikasi sesi gateway...
      </div>
    );
  }

  if (!isAuthenticated) {
    return <LandingPage />;
  }

  return (
    <SocketProvider>
      <MainLayout />
    </SocketProvider>
  );
};

const PlatformProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const isPlatformAuth = !!platformSession.get();

  if (!isPlatformAuth) {
    return <Navigate to="/platform/login" replace />;
  }

  return <>{children}</>;
};

const AppRoutes: React.FC = () => {
  const { isAuthenticated } = useAuth();

  return (
    <Suspense fallback={<div className="flex items-center justify-center min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-500 text-sm">Memuat halaman...</div>}>
    <Routes>
      {/* Public routes */}
      <Route
        path="/login"
        element={isAuthenticated ? <Navigate to="/" replace /> : <LoginPage />}
      />
      <Route
        path="/register"
        element={isAuthenticated ? <Navigate to="/" replace /> : <RegisterPage />}
      />
      <Route path="/invite" element={<InviteAcceptPage />} />
      <Route path="/join" element={<JoinPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/restore-workspace" element={<RestoreWorkspacePage />} />
      <Route path="/privacy" element={<PrivacyPage />} />

      {/* Platform Admin Routes */}
      <Route path="/platform/login" element={<PlatformLoginPage />} />
      <Route
        path="/platform"
        element={
          <PlatformProtectedRoute>
            <PlatformLayout />
          </PlatformProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/platform/workspaces" replace />} />
        <Route path="workspaces" element={<PlatformWorkspacesPage />} />
        <Route path="workspaces/:id" element={<PlatformWorkspaceDetailPage />} />
        <Route path="defaults" element={<PlatformDefaultsPage />} />
        <Route path="audit" element={<PlatformAuditPage />} />
        <Route path="backup" element={<PlatformBackupPage />} />
      </Route>

      {/* Root: Landing page for guests, Dashboard for signed-in users */}
      <Route path="/" element={<HomeEntry />}>
        <Route index element={<DashboardPage />} />
      </Route>

      {/* Protected customer routes */}
      <Route
        element={
          <ProtectedRoute>
            <SocketProvider>
              <MainLayout />
            </SocketProvider>
          </ProtectedRoute>
        }
      >
        <Route path="/connections" element={<ConnectionsPage />} />
        <Route path="/media" element={<MediaPage />} />
        <Route path="/sessions" element={<Navigate to="/connections?tab=sessions" replace />} />
        <Route path="/api-keys" element={<Navigate to="/connections?tab=apikeys" replace />} />
        <Route path="/webhooks" element={<Navigate to="/connections?tab=webhooks" replace />} />
        <Route path="/chats" element={<ChatsPage />} />
        <Route path="/blast" element={<BlastPage />} />
        <Route path="/messages" element={<Navigate to="/chats" replace />} />
        <Route path="/contacts" element={<ContactsPage />} />
        <Route path="/usage" element={<UsagePage />} />
        <Route path="/team" element={<TeamPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/audit-logs" element={<AuditLogsPage />} />
        <Route path="/profile" element={<ProfilePage />} />
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
    </Suspense>
  );
};

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <ToastProvider>
            <ConfirmProvider>
              <BrowserRouter>
                <AppRoutes />
              </BrowserRouter>
            </ConfirmProvider>
          </ToastProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
