import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { CohortAnalytics } from '@shared/index.js';
import { apiFetch, ApiClientError } from '../api/client';

interface BulkSendResponse {
  configured: boolean;
  total: number;
  sent: number;
  failed: number;
  results: Array<{ email: string; status: 'sent' | 'failed'; error?: string }>;
}

interface OfficerDashboardProps {
  token: string;
}

export default function OfficerDashboard({ token }: OfficerDashboardProps) {
  const [activeSubTab, setActiveSubTab] = useState<'analytics' | 'announcements' | 'interviews'>(
    'analytics',
  );
  const [analytics, setAnalytics] = useState<CohortAnalytics | null>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Announcement state
  const [company, setCompany] = useState('');
  const [roleTitle, setRoleTitle] = useState('');
  const [eligibility, setEligibility] = useState('CGPA >= 7.0, All CS/IT');
  const [deadline, setDeadline] = useState('');
  const [applyUrl, setApplyUrl] = useState('https://');
  const [notes, setNotes] = useState('');
  const [recipientsRaw, setRecipientsRaw] = useState('');
  const [sendingBulk, setSendingBulk] = useState(false);
  const [bulkSummary, setBulkSummary] = useState<BulkSendResponse | null>(null);

  // Interview notification state
  const [intCompany, setIntCompany] = useState('');
  const [roundName, setRoundName] = useState('Technical Round 1');
  const [interviewDateTime, setInterviewDateTime] = useState('2026-12-20T10:00');
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [locationOrLink, setLocationOrLink] = useState('https://meet.example.com/campus');
  const [instructions, setInstructions] = useState('Join 10 minutes early with your ID.');
  const [intRecipientsRaw, setIntRecipientsRaw] = useState('');
  const [intSummary, setIntSummary] = useState<BulkSendResponse | null>(null);

  const loadDemoCohort = async () => {
    setLoadingAnalytics(true);
    setError(null);
    try {
      const data = await apiFetch<CohortAnalytics>('/api/officer/demo-cohort', { token });
      setAnalytics(data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load cohort analytics.');
    } finally {
      setLoadingAnalytics(false);
    }
  };

  useEffect(() => {
    void loadDemoCohort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const handleCsvUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);

    if (!file.name.toLowerCase().endsWith('.csv')) {
      setError('Please upload a valid .csv file.');
      return;
    }
    if (file.size > 512_000) {
      setError('CSV file exceeds 512 KB limit.');
      return;
    }

    setLoadingAnalytics(true);
    try {
      const csvContent = await file.text();
      const data = await apiFetch<CohortAnalytics>('/api/officer/analyze-csv', {
        token,
        body: {
          filename: file.name,
          mimeType: file.type || 'text/csv',
          csvContent,
        },
      });
      setAnalytics(data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'CSV analysis failed.');
    } finally {
      setLoadingAnalytics(false);
    }
  };

  const handleSendAnnouncement = async (e: FormEvent) => {
    e.preventDefault();
    setSendingBulk(true);
    setError(null);
    setBulkSummary(null);
    try {
      const res = await apiFetch<BulkSendResponse>('/api/email/announcement', {
        token,
        body: {
          company,
          roleTitle,
          eligibility,
          deadline,
          applyUrl,
          notes,
          recipientsRaw,
        },
      });
      setBulkSummary(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to send announcement.');
    } finally {
      setSendingBulk(false);
    }
  };

  const handleSendInterview = async (e: FormEvent) => {
    e.preventDefault();
    setSendingBulk(true);
    setError(null);
    setIntSummary(null);
    try {
      const iso = new Date(interviewDateTime).toISOString();
      const res = await apiFetch<BulkSendResponse>('/api/email/interview-notification', {
        token,
        body: {
          company: intCompany,
          roundName,
          interviewDateTimeIso: iso,
          durationMinutes,
          locationOrLink,
          instructions,
          recipientsRaw: intRecipientsRaw,
        },
      });
      setIntSummary(res);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to send interview notification.',
      );
    } finally {
      setSendingBulk(false);
    }
  };

  return (
    <section aria-label="Placement Officer Dashboard">
      <div className="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'analytics'}
          className="tab-btn"
          onClick={() => setActiveSubTab('analytics')}
        >
          Cohort Analytics
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'announcements'}
          className="tab-btn"
          onClick={() => setActiveSubTab('announcements')}
        >
          Placement Announcements
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'interviews'}
          className="tab-btn"
          onClick={() => setActiveSubTab('interviews')}
        >
          Interview Notifications (.ics)
        </button>
      </div>

      {error && (
        <div className="alert alert-danger" role="alert" aria-live="assertive">
          {error}
        </div>
      )}

      {activeSubTab === 'analytics' && (
        <div>
          <div className="card">
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '0.75rem',
              }}
            >
              <div>
                <h2 style={{ marginBottom: '0.25rem' }}>Anonymized Cohort Visibility</h2>
                <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                  No student names or emails are displayed or stored. Upload a CSV (
                  <code>target_role,skills,week</code>) or explore the seeded demo cohort.
                </p>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                <button
                  type="button"
                  className="btn"
                  disabled={loadingAnalytics}
                  onClick={() => void loadDemoCohort()}
                >
                  Load Demo Cohort
                </button>
                <label className="btn btn-primary" style={{ cursor: 'pointer' }}>
                  Upload Cohort CSV
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    className="sr-only"
                    onChange={(e) => void handleCsvUpload(e)}
                  />
                </label>
              </div>
            </div>
          </div>

          {analytics && (
            <>
              {analytics.warnings.length > 0 && (
                <div className="alert alert-warning" role="status">
                  {analytics.warnings.join(' ')}
                </div>
              )}

              <div className="grid-4" style={{ marginBottom: '1rem' }}>
                <div className="stat-card">
                  <div className="stat-value">{analytics.totalStudents}</div>
                  <div className="stat-label">
                    Students ({analytics.source === 'demo' ? 'Seeded Demo' : 'Uploaded CSV'})
                  </div>
                </div>
                <div className="stat-card">
                  <div className="stat-value">{analytics.averageReadinessOverall}%</div>
                  <div className="stat-label">Avg Cohort Readiness</div>
                </div>
                <div className="stat-card">
                  <div className="stat-value">{analytics.topSkillGaps[0]?.skill ?? 'N/A'}</div>
                  <div className="stat-label">Top Cohort Skill Gap</div>
                </div>
                <div className="stat-card">
                  <div className="stat-value">{analytics.averageReadinessByRole.length}</div>
                  <div className="stat-label">Active Target Roles</div>
                </div>
              </div>

              <div className="grid-2">
                <div className="card">
                  <h3>Average Readiness by Role (%)</h3>
                  <div style={{ width: '100%', height: 280 }}>
                    <ResponsiveContainer>
                      <BarChart data={analytics.averageReadinessByRole}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="roleId" tick={{ fontSize: 11 }} />
                        <YAxis domain={[0, 100]} />
                        <Tooltip />
                        <Bar dataKey="avgReadiness" fill="#1d4ed8" name="Avg Readiness %" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="card">
                  <h3>Top 10 Skill Gaps (Missing Students)</h3>
                  <div style={{ width: '100%', height: 280 }}>
                    <ResponsiveContainer>
                      <BarChart data={analytics.topSkillGaps} layout="vertical">
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis type="number" />
                        <YAxis dataKey="skill" type="category" width={120} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="missingCount" fill="#b45309" name="Missing Count" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="card">
                  <h3>Readiness Distribution</h3>
                  <div style={{ width: '100%', height: 260 }}>
                    <ResponsiveContainer>
                      <BarChart data={analytics.readinessDistribution}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="bucket" />
                        <YAxis />
                        <Tooltip />
                        <Bar dataKey="count" fill="#15803d" name="Students" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="card">
                  <h3>Cohort Progress Trend</h3>
                  <div style={{ width: '100%', height: 260 }}>
                    <ResponsiveContainer>
                      <LineChart data={analytics.progressTrend}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="label" />
                        <YAxis domain={[0, 100]} />
                        <Tooltip />
                        <Line
                          type="monotone"
                          dataKey="avgReadiness"
                          stroke="#1d4ed8"
                          strokeWidth={2}
                          name="Avg Readiness %"
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {activeSubTab === 'announcements' && (
        <div className="card">
          <h2>Send Placement Drive Announcement</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
            Sent individually per recipient (addresses are never exposed to peers; max 200 per send).
          </p>
          <form onSubmit={(e) => void handleSendAnnouncement(e)}>
            <div className="grid-2">
              <div className="form-field">
                <label htmlFor="ann-company">Company</label>
                <input
                  id="ann-company"
                  className="input"
                  required
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label htmlFor="ann-role">Role Title</label>
                <input
                  id="ann-role"
                  className="input"
                  required
                  value={roleTitle}
                  onChange={(e) => setRoleTitle(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label htmlFor="ann-elig">Eligibility</label>
                <input
                  id="ann-elig"
                  className="input"
                  required
                  value={eligibility}
                  onChange={(e) => setEligibility(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label htmlFor="ann-deadline">Deadline</label>
                <input
                  id="ann-deadline"
                  className="input"
                  required
                  placeholder="2026-12-25"
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                />
              </div>
            </div>
            <div className="form-field">
              <label htmlFor="ann-url">Application URL (HTTPS only)</label>
              <input
                id="ann-url"
                type="url"
                className="input"
                required
                value={applyUrl}
                onChange={(e) => setApplyUrl(e.target.value)}
              />
            </div>
            <div className="form-field">
              <label htmlFor="ann-notes">Notes (optional)</label>
              <input
                id="ann-notes"
                className="input"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
            <div className="form-field">
              <label htmlFor="ann-recipients">Recipient Emails (comma or newline separated)</label>
              <textarea
                id="ann-recipients"
                className="textarea"
                required
                placeholder="student1@campus.edu, student2@campus.edu"
                value={recipientsRaw}
                onChange={(e) => setRecipientsRaw(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={sendingBulk}>
              {sendingBulk ? 'Sending...' : 'Broadcast Announcement'}
            </button>
          </form>

          {bulkSummary && (
            <div className="alert alert-info" style={{ marginTop: '1rem' }} aria-live="polite">
              <strong>
                Summary: {bulkSummary.sent}/{bulkSummary.total} sent ({bulkSummary.failed} failed)
              </strong>
              <ul>
                {bulkSummary.results.map((r) => (
                  <li key={r.email}>
                    {r.email}: {r.status} {r.error ? `(${r.error})` : ''}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {activeSubTab === 'interviews' && (
        <div className="card">
          <h2>Send Interview Notification (.ics Calendar Invite)</h2>
          <form onSubmit={(e) => void handleSendInterview(e)}>
            <div className="grid-2">
              <div className="form-field">
                <label htmlFor="int-company">Company</label>
                <input
                  id="int-company"
                  className="input"
                  required
                  value={intCompany}
                  onChange={(e) => setIntCompany(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label htmlFor="int-round">Round Name</label>
                <input
                  id="int-round"
                  className="input"
                  required
                  value={roundName}
                  onChange={(e) => setRoundName(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label htmlFor="int-dt">Date &amp; Time</label>
                <input
                  id="int-dt"
                  type="datetime-local"
                  className="input"
                  required
                  value={interviewDateTime}
                  onChange={(e) => setInterviewDateTime(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label htmlFor="int-dur">Duration (minutes)</label>
                <input
                  id="int-dur"
                  type="number"
                  min={15}
                  max={240}
                  className="input"
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                />
              </div>
            </div>
            <div className="form-field">
              <label htmlFor="int-loc">Location or Meeting Link</label>
              <input
                id="int-loc"
                className="input"
                required
                value={locationOrLink}
                onChange={(e) => setLocationOrLink(e.target.value)}
              />
            </div>
            <div className="form-field">
              <label htmlFor="int-inst">Instructions</label>
              <input
                id="int-inst"
                className="input"
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
              />
            </div>
            <div className="form-field">
              <label htmlFor="int-recipients">Recipient Emails</label>
              <textarea
                id="int-recipients"
                className="textarea"
                required
                value={intRecipientsRaw}
                onChange={(e) => setIntRecipientsRaw(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={sendingBulk}>
              {sendingBulk ? 'Sending...' : 'Send Interview Invites'}
            </button>
          </form>

          {intSummary && (
            <div className="alert alert-info" style={{ marginTop: '1rem' }} aria-live="polite">
              <strong>
                Summary: {intSummary.sent}/{intSummary.total} sent ({intSummary.failed} failed)
              </strong>
              <ul>
                {intSummary.results.map((r) => (
                  <li key={r.email}>
                    {r.email}: {r.status} {r.error ? `(${r.error})` : ''}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
