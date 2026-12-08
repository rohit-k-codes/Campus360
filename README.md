# Campus360

**Vertical:** Campus Placement & Career Readiness  
**Problem:** Students lack clarity on which skills they are missing for target placement roles, prepare without structured sequencing, and receive fragmented placement communication. Meanwhile, placement cells lack cohort-level visibility into readiness gaps.  
**Solution:** Campus360 is a **stateless, zero-database** placement intelligence platform combining a deterministic skill/roadmap/quiz engine, Gemini AI coaching with graceful fallbacks, SMTP + `.ics` calendar communications, and an anonymized Placement Officer analytics dashboard.

Live Demo : https://campussolution-ten.vercel.app/
---

## Architecture ("Stateless by Design")

```mermaid
flowchart LR
  U[Student / Officer Browser<br/>React State Only] -->|HTTPS + Bearer JWT| E[Express API + Helmet + Zod]
  E -->|Pure Functions| C[Core Engine<br/>Normalizer / Scoring / TopoSort / Quiz / CSV]
  C -->|Read-only Cache| D[(Static JSON<br/>Roles, Skills, Questions)]
  E -->|Scoped Prompts + Delimiters| G[Gemini AI<br/>+ Deterministic Fallback]
  E -->|TLS + Pooled SMTP + .ics| S[SMTP Mailer]
```

### Why Stateless & Its Trade-offs

- **Zero persistence**: No database, no file writes, and no `localStorage`/`sessionStorage`/cookies for app data. All user state lives in React memory during the session and is sent per request when needed.
- **Trade-offs**:
  - Refreshing the browser clears the session (mitigated by optional **Download My Progress (JSON)** and **Import Progress**, where the server validates strictly with Zod and recomputes all derived scores).
  - Session expiry (default 45 min) requires OTP re-login (no refresh token store).
  - Reminders use on-demand `.ics` calendar attachments rather than server-side cron jobs.

---

## Core Deterministic Logic

1. **Skill Normalizer & Extractor**: Lowercases, trims, maps aliases (`js -> javascript`, `postgres -> sql`, `ml -> machine learning`), deduplicates via `Map`/`Set` in `O(n)`, and extracts skills from pasted plain-text resumes (max 20,000 chars).
2. **Weighted Role Readiness Scoring (`0–100`)**:
   $$\text{Readiness} = \text{round}\left(\frac{\sum_{s \in \text{matched}} w_s}{\sum_{s \in \text{role}} w_s} \times 100\right)$$
   Returns matched skills, missing skills ranked by weight, an explainable "why" summary, and best-fit role ranking across 10 campus roles.
3. **Prerequisite-Ordered Roadmap**: Collects missing role skills plus transitive missing prerequisites, runs **Kahn's topological sort** (prioritizing higher-weight skills among zero-in-degree candidates and rejecting cycles), and allocates hours week-by-week with milestones.
4. **Adaptive Quiz Engine**: Steps difficulty up (`easy -> medium -> hard`) after a 2-question correct streak and down on misses; unlocks skill mastery and achievement events that update readiness live.

---

## Gemini AI Features (Server-Side Only)

1. **AI Resume Feedback** — strengths, missing technical keywords, improvements, and project ideas.
2. **Personalized Roadmap Explanation** — explains prerequisite ordering and role impact.
3. **AI Mock Interview** — tailored technical & HR questions.
4. **Answer Evaluation** — scores correctness, clarity, and completeness (`0–10`) with actionable suggestions.
5. **AI Career Chatbot** — bounded client-supplied history (max 10 turns), scoped to career/study topics.

All AI features receive only the selected role, skills, readiness, study capacity, and target date (never account identifiers). Gemini responses use Zod validation, a 30-second per-call timeout, one jittered retry for throttling/upstream outages, and configured model fallbacks. Context-specific Campus360 guidance remains available without an API key; each result names its source in a neutral text label.

---

## SMTP Email Features (TLS + Pooled)

1. **Welcome Email** (sent when user checks "I'm new" during OTP verification).
2. **Weekly Progress Report** (on-demand; recipient taken strictly from verified JWT).
3. **Preparation Reminders** with attached `.ics` calendar invite.
4. **Placement Drive Announcements** (Officer only; max 200 recipients, individual sends, per-recipient summary).
5. **Achievement Notifications** (authenticated student).
6. **Interview Notifications** (Officer only; with `.ics` calendar attachment).

---

## Campus360 Problem-Statement Alignment

| Requirement                 | Feature that addresses it                                                                                                                                                                                   |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Campus placement and skills | Role readiness scoring, prioritized skill gaps, resume skill extraction, adaptive quizzes, and prerequisite-ordered roadmaps.                                                                               |
| Smart assistant             | Role-aware Gemini coaching for resume feedback, roadmap explanations, mock interviews, answer evaluation, and career chat, with a named contextual guidance-engine source when using deterministic results. |
| Logical decisions           | Explainable weighted readiness scores, prerequisite graph ordering, explicit next-best action reasoning, and cohort aggregates for officer planning.                                                        |
| Real-world usability        | Stateless sessions and portable progress, first-run onboarding, email and calendar previews in demo mode, accessible workflows, and anonymized cohort analytics.                                            |

---

## Security Highlights

- Passwordless 6-digit OTP (`crypto.randomInt`) + salted HMAC challenge + `crypto.timingSafeEqual` + max 5 verify attempts.
- Short-lived HS256 JWT (`jose`) with `iss`, `aud`, `exp`, `jti`.
- `helmet` strict CSP (no inline scripts, no `eval`), HSTS in production, strict CORS, 100 KB JSON body cap, `zod` `.strict()` validation on every route.
- CSV hardening: `.csv` extension check, 512 KB cap, 1,000-row / 20-col caps, formula-injection neutralization (`= + - @`), anonymized aggregates by default.
- See [SECURITY.md](./SECURITY.md) for the full STRIDE-lite threat model.

---

## Tech Stack

- **Backend**: Node.js 20+, TypeScript (strict), Express, Zod, Helmet, express-rate-limit, jose, nodemailer, `@google/genai`, pino, ics, compression
- **Frontend**: React 18, TypeScript, Vite, Recharts, lightweight accessible CSS
- **Quality**: Vitest, Supertest, ESLint, Prettier, GitHub Actions CI

---

## Environment Variables

| Variable                                        | Required | Default                   | Description                                                          |
| ----------------------------------------------- | -------- | ------------------------- | -------------------------------------------------------------------- |
| `NODE_ENV`                                      | Yes      | `development`             | `development`, `test`, or `production`                               |
| `PORT`                                          | No       | `3000`                    | HTTP server port                                                     |
| `APP_ORIGIN`                                    | No       | `VERCEL_URL` or localhost | Allowed CORS origin and CSP `connect-src`; overrides Vercel fallback |
| `VERCEL_URL`                                    | No       | Vercel-provided           | Used as the app-origin fallback when `APP_ORIGIN` is unset           |
| `JWT_SECRET`                                    | Yes      | —                         | Min 32-char secret for session & challenge JWTs                      |
| `OTP_SECRET`                                    | Yes      | —                         | Min 32-char secret for OTP HMACs                                     |
| `SESSION_TTL_MINUTES`                           | No       | `30`                      | Session JWT lifetime (15–60)                                         |
| `OFFICER_EMAILS`                                | No       | `""`                      | Comma-separated allowlist of officer emails                          |
| `ALLOWED_EMAIL_DOMAINS`                         | No       | `""`                      | Optional comma-separated campus email domains                        |
| `DEMO_LOGIN_ENABLED`                            | No       | `true` in development     | Enables the no-email demo entry point; set explicitly in deployment  |
| `GEMINI_API_KEY`                                | No       | `""`                      | Gemini API key (server-side only; falls back if empty)               |
| `GEMINI_MODEL`                                  | No       | `gemini-2.5-flash`        | Gemini model ID                                                      |
| `GEMINI_FALLBACK_MODELS`                        | No       | `""`                      | Comma-separated alternate model IDs                                  |
| `GEMINI_DAILY_CAP`                              | No       | `500`                     | Global daily AI call cap                                             |
| `SMTP_HOST` / `PORT` / `USER` / `PASS` / `FROM` | No       | —                         | Pooled TLS SMTP configuration                                        |

---

## Local Setup & Testing

```bash
cp .env.example .env
npm install
npm run lint
npm run typecheck
npm test
npm run build
npm start
```

### Manual Lighthouse

Build and run the production app with the deployment environment configured, then open its URL in Chrome DevTools and run Lighthouse for desktop and mobile. Record Accessibility, Performance, and Best Practices scores with the review results. Lighthouse is not run in CI.

### Demo Access Instructions

Select **Try the demo (no sign-in)** on the login page. It opens a 20-minute student session with synthetic data, access to seeded read-only officer analytics, and email previews that are never sent. The demo endpoint is deliberately unauthenticated and is protected by a per-IP rate limit. `DEMO_LOGIN_ENABLED` defaults to enabled in development; Render sets it explicitly for the judged deployment. Set it to `false` to hide the button and return 404 from the endpoint.

---

## Deployment (Render Free Tier)

1. Push this repository to GitHub (`main` branch).
2. On [Render](https://render.com), create a **New Blueprint** (uses `render.yaml`) or **New Web Service**:
   - **Build Command**: `npm ci && npm run build`
   - **Start Command**: `npm start`
   - **Health Check Path**: `/api/health`
3. Set `APP_ORIGIN` (your Render URL), `OFFICER_EMAILS`, `GEMINI_API_KEY`, and `SMTP_*` variables in Render's dashboard (`JWT_SECRET` and `OTP_SECRET` are auto-generated by `render.yaml`).

**Live Demo URL:** `https://campus360.onrender.com` _(replace with your deployed URL)_

## Deploy on Vercel

1. Import the GitHub repository into Vercel and keep the repository root as the project root.
2. Use the included `vercel.json`: it runs `npm run build`, publishes `dist/client` to the CDN, routes `/api/*` to the Express function, and rewrites other application routes to the SPA entry point.
3. Configure `JWT_SECRET` and `OTP_SECRET` as random secrets of at least 32 characters. Set `APP_ORIGIN` to the deployed app origin (recommended for custom domains); if unset, the server derives it from Vercel's `VERCEL_URL`.
4. Configure `DEMO_LOGIN_ENABLED`, `GEMINI_API_KEY`, and any required `SMTP_*`, officer, and campus-domain variables in Vercel's project settings. Redeploy after changing environment variables.
5. Confirm the deployment at `/api/health`. The Express function has `maxDuration: 300` seconds, the highest duration available on Vercel Hobby and compatible with the standard plan. This accommodates the 30-second Gemini request timeout, its single retry, and a primary model plus two fallback models. See [Vercel function duration limits](https://vercel.com/docs/functions/configuring-functions/duration).

---

## Screenshots

![Student workspace placeholder](docs/screenshots/student-workspace-placeholder.png)
![Officer dashboard placeholder](docs/screenshots/officer-dashboard-placeholder.png)
![Accessibility and mobile placeholder](docs/screenshots/mobile-placeholder.png)

## Accessibility Statement

Campus360 uses semantic landmarks, a skip link, one primary page heading, route focus management, visible focus indicators, live async status, native confirmation dialogs, 44px controls, reduced-motion support, and text alternatives for chart data. Chart data is also exposed through “View as table” controls.

## Verification Results

Latest local `npm.cmd run verify`:

| Metric                               | Target               | Measured                                   | Remaining gap                            |
| ------------------------------------ | -------------------- | ------------------------------------------ | ---------------------------------------- |
| Verification command                 | Pass                 | Pass                                       | None                                     |
| Tests                                | All pass             | 93 / 93                                    | None                                     |
| Overall statement coverage           | >= 90%               | 95.21%                                     | None                                     |
| Core/auth/AI/email/schema statements | >= 95%               | 96.19% / 96.27% / 95.93% / 95.01% / 99.57% | None                                     |
| Initial JavaScript gzip              | <= 200 KB            | 20 KiB                                     | None                                     |
| Production dependency audit (high+)  | 0 findings           | 0 findings                                 | None                                     |
| Production CSP header checks         | No unsafe directives | Pass; `frame-ancestors 'none'` is present  | Browser-level production check not run   |
| Lighthouse accessibility             | >= 98                | Not run                                    | Not measured                             |
| Lighthouse performance               | >= 95                | Not run                                    | Not measured                             |
| Lighthouse best practices            | >= 97                | Not run                                    | Not measured                             |
| Offline Playwright demo smoke        | Reliable run         | Not added                                  | Mocked end-to-end reliability not proven |

Use the manual Lighthouse instructions above for browser-based scores. The initial JavaScript gzip budget excludes the separately lazy-loaded charts chunk.

Assumptions and limitations include stateless refresh loss, in-memory OTP/rate-limit state, on-demand SMTP only, and no long-term cohort database.
