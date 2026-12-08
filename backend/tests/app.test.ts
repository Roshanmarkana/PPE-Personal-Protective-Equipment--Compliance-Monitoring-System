import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/app.js';

describe('Backend API core contracts', () => {
  it('GET /health returns ok status', async () => {
    const app = buildApp();
    const res = await app.inject({ method: 'GET', url: '/health' });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.equal(body.status, 'ok');
    assert.ok(body.timestamp);
    await app.close();
  });

  it('rejects unauthenticated requests to protected endpoints', async () => {
    const app = buildApp();
    const res = await app.inject({ method: 'GET', url: '/api/employees' });
    assert.equal(res.statusCode, 401);
    const body = res.json();
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'UNAUTHORIZED');
    await app.close();
  });

  it('rejects invalid bearer tokens instead of silently falling back to admin', async () => {
    const app = buildApp();
    const res = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: 'Bearer forged-invalid-token' },
    });
    assert.equal(res.statusCode, 401);
    await app.close();
  });

  it('authenticates development admin login and allows /api/auth/me', async () => {
    const app = buildApp();
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'admin@safeguard.com', password: 'admin123' },
    });
    assert.equal(loginRes.statusCode, 200);
    const loginBody = loginRes.json();
    assert.equal(loginBody.success, true);
    assert.equal(loginBody.data.accessToken, 'dev-admin-token');

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${loginBody.data.accessToken}` },
    });
    assert.equal(meRes.statusCode, 200);
    const meBody = meRes.json();
    assert.equal(meBody.data.email, 'admin@safeguard.com');
    await app.close();
  });

  it('rejects wrong password for dev admin login', async () => {
    const app = buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'admin@safeguard.com', password: 'wrongpassword' },
    });
    assert.equal(res.statusCode, 401);
    await app.close();
  });

  it('validates UUID parameters on employee report endpoint', async () => {
    const app = buildApp();
    const res = await app.inject({
      method: 'GET',
      url: '/api/reports/employee/not-a-uuid',
      headers: { authorization: 'Bearer dev-admin-token' },
    });
    assert.equal(res.statusCode, 422);
    const body = res.json();
    assert.equal(body.error.code, 'VALIDATION_ERROR');
    await app.close();
  });

  it('blocks path traversal on local files endpoint', async () => {
    const app = buildApp();
    const res = await app.inject({
      method: 'GET',
      url: '/api/files/snapshots/..%5c..%5cpackage.json',
    });
    assert.equal(res.statusCode, 403);
    await app.close();
  });

  it('allows logout cleanly without Supabase credentials', async () => {
    const app = buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
    });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.equal(body.success, true);
    await app.close();
  });
});
