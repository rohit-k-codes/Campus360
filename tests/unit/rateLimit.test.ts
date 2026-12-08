import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { AuthenticatedRequest } from '../../server/src/middleware/auth.js';
import { createAiUserLimiter } from '../../server/src/middleware/rateLimit.js';

describe('AI request limits', () => {
  it('caps demo requests by JWT session id rather than sharing a bucket', async () => {
    let sessionId = 'demo-session-a';
    const app = express();
    app.use((req: AuthenticatedRequest, _res, next) => {
      req.user = {
        email: 'demo-user@demo.invalid',
        role: 'student',
        demo: true,
        exp: Math.floor(Date.now() / 1000) + 1200,
        jti: sessionId,
      };
      next();
    });
    app.use(createAiUserLimiter(false));
    app.get('/ai', (_req, res) => res.json({ ok: true }));

    for (let index = 0; index < 25; index += 1) {
      expect((await request(app).get('/ai')).status).toBe(200);
    }
    expect((await request(app).get('/ai')).status).toBe(429);

    sessionId = 'demo-session-b';
    expect((await request(app).get('/ai')).status).toBe(200);
  });
});
