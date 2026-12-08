import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import type { EmailPreview } from '@shared/index.js';
import { apiFetch } from './api/client';
import { EmailPreviewModal } from './components/EmailPreviewModal';
import { LoginPage } from './pages/LoginPage';
import { StudentWorkspace } from './pages/StudentWorkspace';
import { useAppState, type SessionUser } from './state/useAppState';

const OfficerDashboard = lazy(() => import('./pages/OfficerDashboard'));

export function App() {
  const { state, setState, resetSession, buildProgressExport, appendChatExchange } = useAppState();
  const [demoLoginEnabled, setDemoLoginEnabled] = useState(false);
  const [workspaceMode, setWorkspaceMode] = useState<'student' | 'officer'>('student');
  const [welcomeBanner, setWelcomeBanner] = useState<string | null>(null);
  const [emailPreview, setEmailPreview] = useState<EmailPreview | null>(null);
  const [theme, setTheme] = useState<'system' | 'light' | 'dark'>('system');

  useEffect(() => {
    document.documentElement.dataset.theme = theme === 'system' ? '' : theme;
  }, [theme]);

  useEffect(() => {
    const controller = new AbortController();
    void apiFetch<{ demoLoginEnabled: boolean }>('/api/config', { signal: controller.signal })
      .then((config) => setDemoLoginEnabled(config.demoLoginEnabled))
      .catch(() => setDemoLoginEnabled(false));
    return () => controller.abort();
  }, []);

  const handleAuthenticated = (
    token: string,
    user: SessionUser,
    welcomeEmailSent: boolean,
    welcomePreview?: EmailPreview,
  ) => {
    setState((prev) => ({ ...prev, token, user }));
    setWorkspaceMode(user.role === 'officer' ? 'officer' : 'student');
    if (welcomePreview) setEmailPreview(welcomePreview);
    if (welcomeEmailSent) {
      setWelcomeBanner(`Welcome email sent to ${user.email}.`);
    }
  };
  const closeEmailPreview = useCallback(() => setEmailPreview(null), []);
  const hasOfficerView = state.user?.role === 'officer' || state.user?.demo === true;

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      <header className="topbar">
        <div className="brand">
          <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" fill="none">
            <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2.2" />
            <path d="M8 12l3 3 5-6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
          <span>Campus360</span>
          <span className="badge badge-primary">Stateless Session</span>
        </div>

        <nav aria-label="Session Controls" className="session-controls">
          <button
            type="button"
            className="btn btn-sm"
            aria-label={`Theme: ${theme}. Activate to change`}
            onClick={() =>
              setTheme((current) =>
                current === 'system' ? 'light' : current === 'light' ? 'dark' : 'system',
              )
            }
          >
            {theme === 'system'
              ? 'System theme'
              : `${theme[0]?.toUpperCase()}${theme.slice(1)} theme`}
          </button>
          {state.user && (
            <>
              <span className="badge">
                {state.user.email} ({state.user.role})
              </span>
              {hasOfficerView && (
                <>
                  <button
                    type="button"
                    className={`btn btn-sm ${workspaceMode === 'officer' ? 'btn-primary' : ''}`}
                    onClick={() => setWorkspaceMode('officer')}
                  >
                    {state.user.demo ? 'Demo Officer View' : 'Officer View'}
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${workspaceMode === 'student' ? 'btn-primary' : ''}`}
                    onClick={() => setWorkspaceMode('student')}
                  >
                    Student View
                  </button>
                </>
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setWelcomeBanner(null);
                  setEmailPreview(null);
                  resetSession();
                }}
              >
                Sign Out
              </button>
            </>
          )}
        </nav>
      </header>

      <main id="main-content" className="main-container" tabIndex={-1}>
        {welcomeBanner && (
          <div className="alert alert-success" role="status">
            {welcomeBanner}
          </div>
        )}

        {!state.token || !state.user ? (
          <LoginPage demoLoginEnabled={demoLoginEnabled} onAuthenticated={handleAuthenticated} />
        ) : workspaceMode === 'officer' && hasOfficerView ? (
          <Suspense fallback={<div className="card">Loading Officer Analytics...</div>}>
            <OfficerDashboard
              token={state.token}
              demoMode={state.user.demo === true}
              onEmailPreview={setEmailPreview}
            />
          </Suspense>
        ) : (
          <StudentWorkspace
            state={state}
            setState={setState}
            buildProgressExport={buildProgressExport}
            appendChatExchange={appendChatExchange}
            onEmailPreview={setEmailPreview}
          />
        )}
      </main>
      {emailPreview && <EmailPreviewModal preview={emailPreview} onClose={closeEmailPreview} />}
    </div>
  );
}
export default App;
