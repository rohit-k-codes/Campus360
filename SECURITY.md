# Campus360 Security Architecture

## 1. Data-Flow & Zero-Persistence Guarantee

- **Server**: Completely stateless across requests. No database, no filesystem writes, and no in-memory user profiles, resumes, or quiz histories. In-process memory is used strictly for ephemeral operational controls (rate-limit counters, per-challenge OTP attempt counters, used challenge `jti` set, daily AI quota counter, and read-only static JSON catalog cache).
- **Client**: All user state (session JWT, resume text, skills, roadmap, quiz stats, chat history) lives exclusively in React component memory. `localStorage`, `sessionStorage`, `IndexedDB`, and cookies are never used for application data.
- **Portability**: Users may optionally export/import a client-held JSON progress file. On import, the server validates the payload with a strict Zod schema (`ProgressExportSchema`), ignores any client-claimed scores, and recomputes all readiness and roadmap values deterministically.

## 2. Threat Model (STRIDE-Lite)

| Threat                                | Category                    | Mitigation                                                                                                                                                                                                        |
| ------------------------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Forged or tampered OTP/session tokens | Spoofing / Tampering        | HMAC-SHA256 OTP challenge with random 16-byte salt + `jose` HS256 JWT (`iss`, `aud`, `exp`, `jti`), verified with `crypto.timingSafeEqual`. Startup fails if secrets < 32 chars.                                  |
| OTP brute-force or user enumeration   | Spoofing / Info Disclosure  | Strict IP & email rate limits, max 5 verify attempts per challenge, generic responses, and redacted Pino logs.                                                                                                    |
| Privilege escalation to Officer       | Elevation of Privilege      | `officer` role is assigned server-side only from `OFFICER_EMAILS` allowlist; `requireRole('officer')` enforced on all officer/broadcast routes; strict Zod schemas reject unknown keys.                           |
| Prompt injection via resume/answers   | Tampering / Info Disclosure | System guard instructs Gemini to treat `<UNTRUSTED_USER_DATA>` strictly as data; closing tags are neutralized; inputs/outputs capped; no PII/emails/secrets sent to Gemini; Zod validates structured JSON output. |
| XSS from AI or user text              | Tampering                   | React auto-escapes all text; `dangerouslySetInnerHTML` is never used; Helmet enforces strict CSP (`script-src 'self'`, no inline scripts, no `eval`).                                                             |
| Email header injection / phishing     | Tampering / Repudiation     | CR/LF stripped from all email headers; HTML entities escaped in templates; links restricted to `https://`; bulk sends use individual emails (never exposing peer addresses).                                      |
| CSV formula injection / DoS           | Tampering / DoS             | `.csv` extension & 512 KB size check; max 1,000 rows & 20 cols; leading `=`, `+`, `-`, `@`, `\t`, `\r` neutralized with `'`; global JSON body limit 100 KB.                                                       |
| SSRF / Open Redirect                  | Tampering                   | Server never fetches user-supplied URLs.                                                                                                                                                                          |

## 3. Known Limitations

1. **Stateless OTP Replay Window**: A used challenge `jti` is tracked in process memory for its 10-minute TTL. If the server restarts or scales horizontally across multiple instances, a captured OTP + challenge could theoretically be replayed within the remaining minutes of its 10-minute window.
2. **Ephemeral Rate Limits**: In-memory rate-limit counters and the daily Gemini cap reset if the process restarts.
3. **No Scheduled Emails**: Because the server stores no user state or background jobs, reminders are delivered on-demand with `.ics` calendar invites so the user's own calendar manages scheduling.
4. **No Refresh Tokens**: Sessions last 45 minutes (`SESSION_TTL_MINUTES`); expiry requires a quick OTP re-login.

## 4. OWASP Top 10 Mapping

| OWASP category                           | Campus360 mitigation                                                                             |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------ |
| A01 Broken Access Control                | JWT authentication, officer role middleware, and officer-only route enforcement                  |
| A02 Cryptographic Failures               | HMAC-SHA256 OTP challenges, HS256 signed JWTs, TLS SMTP, and redacted logs                       |
| A03 Injection                            | Strict Zod schemas, prompt delimiters, CSV formula neutralization, and email header sanitization |
| A04 Insecure Design                      | Stateless architecture, bounded inputs, deterministic scoring, and explicit fallback behavior    |
| A05 Security Misconfiguration            | Helmet CSP/HSTS/frame/referrer headers, CORS origin lock, and no x-powered-by                    |
| A06 Vulnerable Components                | Lockfile installs and npm audit in CI                                                            |
| A07 Authentication Failures              | OTP expiry, replay protection, attempt limits, and auth-specific rate limits                     |
| A08 Software and Data Integrity Failures | Strict progress import validation and server recomputation                                       |
| A09 Logging and Monitoring               | Structured masked Pino logs and no OTP/secret/user identifiers in AI payloads                    |
| A10 SSRF                                 | No server-side fetching of user supplied URLs; outbound integrations are server configured       |
