import React, { useState, type FormEvent } from 'react';
import { apiFetch, ApiClientError } from '../api/client';
import type { EmailPreview } from '@shared/index.js';
import type { SessionUser } from '../state/useAppState';

interface LoginPageProps {
  demoLoginEnabled: boolean;
  onAuthenticated: (
    token: string,
    user: SessionUser,
    welcomeEmailSent: boolean,
    welcomePreview?: EmailPreview,
  ) => void;
}

export function LoginPage({ demoLoginEnabled, onAuthenticated }: LoginPageProps) {
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [challenge, setChallenge] = useState<string | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const handleRequestOtp = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);

    try {
      const res = await apiFetch<{ message: string; challenge: string; expiresInSeconds: number }>(
        '/api/auth/request-otp',
        { body: { email: email.trim() } },
      );
      setChallenge(res.challenge);
      setInfo(res.message);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to request OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoLogin = async () => {
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const res = await apiFetch<{
        token: string;
        user: SessionUser;
        welcomePreview: EmailPreview;
      }>('/api/auth/demo', { body: {} });
      onAuthenticated(res.token, res.user, false, res.welcomePreview);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Demo sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    if (!challenge) return;
    setError(null);
    setLoading(true);

    try {
      const res = await apiFetch<{
        token: string;
        user: SessionUser;
        welcomeEmailSent: boolean;
      }>('/api/auth/verify', {
        body: {
          email: email.trim(),
          otp: otp.trim(),
          challenge,
          isNew,
        },
      });
      onAuthenticated(res.token, res.user, res.welcomeEmailSent);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Verification failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-container">
      <div className="card">
        <h1>Sign in to Campus360</h1>
        <p className="text-muted">
          Passwordless campus email OTP. Your session lives in memory only—nothing is stored on the
          server or in browser storage.
        </p>

        {error && (
          <div className="alert alert-danger" role="alert" aria-live="assertive">
            {error}
          </div>
        )}
        {info && (
          <div className="alert alert-info" role="status" aria-live="polite">
            {info}
          </div>
        )}

        {!challenge ? (
          <form onSubmit={handleRequestOtp}>
            <div className="form-field">
              <label htmlFor="login-email">Email</label>
              <input
                id="login-email"
                type="email"
                className="input"
                required
                autoComplete="email"
                placeholder="student@campus.edu"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div className="checkbox-row">
              <input
                id="login-is-new"
                type="checkbox"
                checked={isNew}
                onChange={(e) => setIsNew(e.target.checked)}
              />
              <label htmlFor="login-is-new">I&apos;m new (send welcome onboarding email)</label>
            </div>

            <button type="submit" className="btn btn-primary" disabled={loading || !email.trim()}>
              {loading ? 'Sending Code...' : 'Send 6-Digit OTP'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp}>
            <div className="form-field">
              <label htmlFor="login-otp">Enter 6-Digit OTP sent to {email}</label>
              <input
                id="login-otp"
                type="text"
                inputMode="numeric"
                pattern="\d{6}"
                maxLength={6}
                className="input"
                required
                placeholder="123456"
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
              />
            </div>

            <div className="button-row">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={loading || otp.trim().length !== 6}
              >
                {loading ? 'Verifying...' : 'Verify & Start Session'}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setChallenge(null);
                  setOtp('');
                  setError(null);
                }}
              >
                Use Different Email
              </button>
            </div>
          </form>
        )}

        {demoLoginEnabled && (
          <div className="demo-login">
            <button
              type="button"
              className="btn"
              disabled={loading}
              onClick={() => void handleDemoLogin()}
            >
              Try the demo (no sign-in)
            </button>
            <p>Sample data, emails are previewed, not sent.</p>
          </div>
        )}
      </div>
    </div>
  );
}
