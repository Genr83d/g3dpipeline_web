import { Component, lazy, Suspense, type ErrorInfo, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import { AuthProvider, useAuth } from './context/AuthProvider';
import { AppearanceProvider, useAppearance } from './context/AppearanceProvider';
import { ToastProvider } from './components/Toast';
import { AuthGate } from './routes/AuthGate';
import { Workspace } from './routes/Workspace';
import { PageHeaderSkeleton, Skeleton } from './components/Skeleton';
import { OnboardingProvider } from './onboarding/OnboardingProvider';

const SignIn = lazy(() => import('./pages/SignIn'));
const SignUp = lazy(() => import('./pages/SignUp'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'));
const Jobs = lazy(() => import('./pages/Jobs'));
const Inventory = lazy(() => import('./pages/Inventory'));
const Maintenance = lazy(() => import('./pages/Maintenance'));
const Hazards = lazy(() => import('./pages/Hazards'));
const Summary = lazy(() => import('./pages/Summary'));
const Archive = lazy(() => import('./pages/Archive'));
const Reports = lazy(() => import('./pages/Reports'));
const Profile = lazy(() => import('./pages/settings/Profile'));
const PersonalInfo = lazy(() => import('./pages/settings/PersonalInfo'));
const Security = lazy(() => import('./pages/settings/Security'));
const Appearance = lazy(() => import('./pages/settings/Appearance'));
const UserManagement = lazy(() => import('./pages/settings/UserManagement'));
const Help = lazy(() => import('./pages/settings/Help'));
const About = lazy(() => import('./pages/settings/About'));

function AdminOnly({ children }: { children: ReactNode }) {
  const { isAdmin } = useAuth();
  return isAdmin ? <>{children}</> : <Navigate to="/" replace />;
}

function ManagerOrAdminOnly({ children }: { children: ReactNode }) {
  const { isManagerOrAdmin } = useAuth();
  return isManagerOrAdmin ? <>{children}</> : <Navigate to="/" replace />;
}

function NonAwfOnly({ children }: { children: ReactNode }) {
  const { profile } = useAuth();
  return profile?.role === 'awf' ? <Navigate to="/" replace /> : <>{children}</>;
}

/** A live role change remounts the complete listener/UI subtree. */
function RoleScopedWorkspace() {
  const { profile } = useAuth();
  if (!profile) return null;
  return (
    <OnboardingProvider key={`${profile.uid}:${profile.role}`}>
      <Workspace />
    </OnboardingProvider>
  );
}

function SettingsFallback() {
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <PageHeaderSkeleton />
      <div className="surface space-y-4 p-5">
        <Skeleton className="h-12" />
        <Skeleton className="h-12" />
        <Skeleton className="h-12" />
      </div>
    </div>
  );
}

function WorkspaceRouteFallback() {
  return (
    <div className="space-y-6">
      <PageHeaderSkeleton actions />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Skeleton className="h-48" />
        <Skeleton className="h-48" />
        <Skeleton className="h-48" />
      </div>
    </div>
  );
}

function AuthRouteFallback() {
  return (
    <div className="auth-backdrop flex min-h-dvh items-center justify-center p-4">
      <div className="surface-strong w-full max-w-sm space-y-5 p-6 sm:p-8">
        <Skeleton className="mx-auto h-16 w-16" />
        <div className="space-y-2">
          <Skeleton className="mx-auto h-5 w-36" />
          <Skeleton className="mx-auto h-4 w-48" />
        </div>
        <Skeleton className="h-11" />
        <Skeleton className="h-11" />
        <Skeleton className="h-11" />
      </div>
    </div>
  );
}

function RouteSuspense({ children }: { children: ReactNode }) {
  return <Suspense fallback={<WorkspaceRouteFallback />}>{children}</Suspense>;
}

function AuthSuspense({ children }: { children: ReactNode }) {
  return <Suspense fallback={<AuthRouteFallback />}>{children}</Suspense>;
}

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Unhandled application error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="auth-backdrop flex min-h-dvh items-center justify-center p-4">
          <div className="surface-strong w-full max-w-md space-y-4 p-6 text-center sm:p-8" role="alert">
            <h1 className="font-display text-xl font-bold">Something went wrong</h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              The page hit an unexpected error. Reload to continue where you left off.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-primary w-full"
            >
              Reload
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function MotionBridge({ children }: { children: ReactNode }) {
  const { motionReduced } = useAppearance();
  return <MotionConfig reducedMotion={motionReduced ? 'always' : 'never'}>{children}</MotionConfig>;
}

export default function App() {
  return (
    <AppErrorBoundary>
      <AppearanceProvider>
        <MotionBridge>
          <ToastProvider>
            <AuthProvider>
              <BrowserRouter>
                <AuthGate
                  signedOut={
                    <Routes>
                      <Route path="/sign-in" element={<AuthSuspense><SignIn /></AuthSuspense>} />
                      <Route path="/sign-up" element={<AuthSuspense><SignUp /></AuthSuspense>} />
                      <Route path="/forgot-password" element={<AuthSuspense><ForgotPassword /></AuthSuspense>} />
                      <Route path="*" element={<Navigate to="/sign-in" replace />} />
                    </Routes>
                  }
                >
                  <Routes>
                    <Route element={<RoleScopedWorkspace />}>
                      <Route index element={<RouteSuspense><Jobs /></RouteSuspense>} />
                      <Route
                        path="inventory"
                        element={
                          <NonAwfOnly>
                            <RouteSuspense><Inventory /></RouteSuspense>
                          </NonAwfOnly>
                        }
                      />
                      <Route
                        path="maintenance"
                        element={
                          <NonAwfOnly>
                            <RouteSuspense><Maintenance /></RouteSuspense>
                          </NonAwfOnly>
                        }
                      />
                      <Route path="hazards" element={<RouteSuspense><Hazards /></RouteSuspense>} />
                      <Route path="summary" element={<RouteSuspense><Summary /></RouteSuspense>} />
                      <Route path="archive" element={<RouteSuspense><Archive /></RouteSuspense>} />
                      <Route
                        path="reports"
                        element={
                          <ManagerOrAdminOnly>
                            <RouteSuspense><Reports /></RouteSuspense>
                          </ManagerOrAdminOnly>
                        }
                      />
                      <Route
                        path="settings/*"
                        element={
                          <Suspense fallback={<SettingsFallback />}>
                            <Routes>
                              <Route path="profile" element={<Profile />} />
                              <Route path="personal" element={<PersonalInfo />} />
                              <Route path="security" element={<Security />} />
                              <Route path="appearance" element={<Appearance />} />
                              <Route path="users" element={<AdminOnly><UserManagement /></AdminOnly>} />
                              <Route path="help" element={<Help />} />
                              <Route path="about" element={<About />} />
                              <Route path="*" element={<Navigate to="/settings/profile" replace />} />
                            </Routes>
                          </Suspense>
                        }
                      />
                      <Route path="*" element={<Navigate to="/" replace />} />
                    </Route>
                  </Routes>
                </AuthGate>
              </BrowserRouter>
            </AuthProvider>
          </ToastProvider>
        </MotionBridge>
      </AppearanceProvider>
    </AppErrorBoundary>
  );
}
