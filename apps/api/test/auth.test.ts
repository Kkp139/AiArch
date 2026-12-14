import { describe, it, expect } from 'vitest';
import { generateOtp, verifyOtp } from '../src/modules/auth/otp.service';
import { validateAdminDeactivation, createSetupToken, verifySetupToken } from '../src/modules/auth/auth.service';
import { checkRoleAccess } from '../src/middleware/rbac.middleware';

describe('Auth, RBAC & OTP Security Rules', () => {
  it('strictly blocks deactivating the last active Admin account', () => {
    // When only 1 active admin exists
    const canDeactivate = validateAdminDeactivation(1);
    expect(canDeactivate.allowed).toBe(false);
    expect(canDeactivate.error).toBe('Cannot deactivate the last active Admin account');

    // When 2 or more active admins exist
    const canDeactivateMultiple = validateAdminDeactivation(2);
    expect(canDeactivateMultiple.allowed).toBe(true);
  });

  it('generates a 6-digit OTP and verifies it with 1-time consumption', () => {
    const mobile = '+919876543210';
    const otp = generateOtp(mobile);
    expect(otp).toHaveLength(6);
    expect(/^\d{6}$/.test(otp)).toBe(true);

    // Correct verification
    const isValid = verifyOtp(mobile, otp);
    expect(isValid).toBe(true);

    // Second attempt fails (consumed / single-use)
    const isReused = verifyOtp(mobile, otp);
    expect(isReused).toBe(false);
  });

  it('rejects incorrect OTPs', () => {
    const mobile = '+919999988888';
    generateOtp(mobile);
    const isValid = verifyOtp(mobile, '000000');
    expect(isValid).toBe(false);
  });

  it('creates single-use time-limited setup token for secure credential onboarding', () => {
    const { token, expiresAt } = createSetupToken();
    expect(token.startsWith('SETUP_V1:')).toBe(true);
    expect(token).toHaveLength(73);
    expect(expiresAt.getTime()).toBeGreaterThan(Date.now());

    const verified = verifySetupToken(token, expiresAt);
    expect(verified).toBe(true);

    // Expired token check
    const pastDate = new Date(Date.now() - 1000);
    const expired = verifySetupToken(token, pastDate);
    expect(expired).toBe(false);
  });

  it('enforces RBAC role restrictions correctly', () => {
    // Admin has access to all
    expect(checkRoleAccess('ADMIN', ['ADMIN', 'STAFF'])).toBe(true);
    expect(checkRoleAccess('ADMIN', ['CLIENT_LEADER'])).toBe(true);

    // Staff cannot access Admin-only routes
    expect(checkRoleAccess('STAFF', ['ADMIN'])).toBe(false);

    // Client Viewer cannot access Client Leader routes
    expect(checkRoleAccess('CLIENT_VIEWER', ['CLIENT_LEADER'])).toBe(false);

    // Client Leader can access Client Leader routes
    expect(checkRoleAccess('CLIENT_LEADER', ['CLIENT_LEADER'])).toBe(true);
  });
});

describe('Full-Stack Auth Controller API Routes', () => {
  it('allows Admin to sign in directly without OTP', async () => {
    const { buildApp } = await import('../src/server');
    const app = await buildApp();

    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        username: 'superadmin',
        password: 'admin123',
      },
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.success).toBe(true);
    expect(body.requireOtp).toBe(false);
    expect(body.user.role).toBe('ADMIN');
    expect(body.token).toBeDefined();
    await app.close();
  }, 30000);

  it('allows Admin to create/invite new team members & clients who then log in directly', async () => {
    const { buildApp } = await import('../src/server');
    const app = await buildApp();

    // 1. Admin logs in directly
    const adminLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'superadmin', password: 'admin123' },
    });
    const adminToken = JSON.parse(adminLogin.body).token;

    // 2. Admin creates a new staff member with auto-generated password (no setup link)
    const testUsername = `priya_${Date.now()}`;
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/auth/users',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        username: testUsername,
        fullName: 'Ar. Priya Sharma',
        role: 'STAFF',
        mobile: '+919876543210',
      },
    });

    expect(createRes.statusCode).toBe(200);
    const createBody = JSON.parse(createRes.body);
    expect(createBody.success).toBe(true);
    expect(createBody.user.username).toBe(testUsername);
    expect(createBody.plainPassword).toBeDefined();
    expect(createBody.plainPassword.length).toBeGreaterThanOrEqual(8);
    expect(createBody.invitationTemplate).toContain(`Username: ${testUsername}`);
    expect(createBody.invitationTemplate).toContain(`Password: ${createBody.plainPassword}`);
    expect(createBody.invitationTemplate).not.toContain('/setup-password');

    // 2b. Duplicate username returns 409; whitespace/short password returns 400
    const dupRes = await app.inject({
      method: 'POST',
      url: '/api/auth/users',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        username: testUsername,
        fullName: 'Duplicate User',
        role: 'STAFF',
        mobile: '+919876543211',
      },
    });
    expect(dupRes.statusCode).toBe(409);

    const badPassRes = await app.inject({
      method: 'POST',
      url: '/api/auth/users',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        username: `bad_${Date.now()}`,
        password: 'has space123',
        fullName: 'Bad Pass User',
        role: 'STAFF',
        mobile: '+919876543212',
      },
    });
    expect(badPassRes.statusCode).toBe(400);

    // 2c. Admin can decrypt/view saved password; non-admin gets 403
    const credRes = await app.inject({
      method: 'GET',
      url: `/api/auth/users/${createBody.user.id}/credential`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(credRes.statusCode).toBe(200);
    expect(JSON.parse(credRes.body).password).toBe(createBody.plainPassword);

    const nonAdminCredRes = await app.inject({
      method: 'GET',
      url: `/api/auth/users/${createBody.user.id}/credential`,
      headers: { authorization: 'Bearer jwt_session_staff' },
    });
    expect(nonAdminCredRes.statusCode).toBe(403);

    // 3. New staff member attempts Login -> receives Device Approval challenge (NO JWT yet!)
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        username: testUsername,
        password: createBody.plainPassword,
      },
    });

    expect([200, 403]).toContain(loginRes.statusCode);
    const loginBody = JSON.parse(loginRes.body);
    if (loginRes.statusCode === 200) {
      expect(loginBody.success).toBe(true);
      expect(loginBody.requireDeviceApproval).toBe(true);
      expect(loginBody.token).toBeUndefined();
      expect(loginBody.approvalChallengeToken).toMatch(/^devchal_/);
      expect(loginBody.userPreview.fullName).toBe('Ar. Priya Sharma');
      expect(loginBody.userPreview.mobile).toBe('+919876543210');

      // Security check: challenge token CANNOT be used as a session Bearer token
      const bypassRes = await app.inject({
        method: 'GET',
        url: '/api/auth/me',
        headers: { authorization: `Bearer ${loginBody.approvalChallengeToken}` },
      });
      expect(bypassRes.statusCode).toBe(401);

      // 4. Staff sends Device Approval Request
      const fp = `test-fp-${Date.now()}`;
      const reqApprovalRes = await app.inject({
        method: 'POST',
        url: '/api/auth/devices/request-approval',
        payload: {
          approvalChallengeToken: loginBody.approvalChallengeToken,
          deviceName: 'Chrome on Windows',
          deviceType: 'DESKTOP',
          os: 'Windows',
          fingerprint: fp,
        },
      });
      expect(reqApprovalRes.statusCode).toBe(200);
      const reqApprovalBody = JSON.parse(reqApprovalRes.body);
      expect(reqApprovalBody.status).toBe('PENDING');

      // Poll before approval -> still PENDING, no token
      const pollPendingRes = await app.inject({
        method: 'POST',
        url: '/api/auth/devices/poll-approval',
        payload: {
          approvalChallengeToken: loginBody.approvalChallengeToken,
          fingerprint: fp,
        },
      });
      expect(pollPendingRes.statusCode).toBe(200);
      expect(JSON.parse(pollPendingRes.body).status).toBe('PENDING');
      expect(JSON.parse(pollPendingRes.body).token).toBeUndefined();

      // 5. Admin approves the device
      const approveRes = await app.inject({
        method: 'POST',
        url: `/api/auth/devices/${reqApprovalBody.deviceId}/approve`,
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(approveRes.statusCode).toBe(200);

      // Poll after approval -> TRUSTED + receives JWT token
      const pollTrustedRes = await app.inject({
        method: 'POST',
        url: '/api/auth/devices/poll-approval',
        payload: {
          approvalChallengeToken: loginBody.approvalChallengeToken,
          fingerprint: fp,
        },
      });
      expect(pollTrustedRes.statusCode).toBe(200);
      const trustedBody = JSON.parse(pollTrustedRes.body);
      expect(trustedBody.status).toBe('TRUSTED');
      expect(trustedBody.token).toBeDefined();
      expect(trustedBody.user.role).toBe('STAFF');

      // Replay check: reusing same challenge token fails with 401
      const replayRes = await app.inject({
        method: 'POST',
        url: '/api/auth/devices/poll-approval',
        payload: {
          approvalChallengeToken: loginBody.approvalChallengeToken,
          fingerprint: fp,
        },
      });
      expect(replayRes.statusCode).toBe(401);

      // Logout revokes the device session token immediately
      const logoutRes = await app.inject({
        method: 'POST',
        url: '/api/auth/logout',
        headers: { authorization: `Bearer ${trustedBody.token}` },
      });
      expect(logoutRes.statusCode).toBe(200);

      const postLogoutMe = await app.inject({
        method: 'GET',
        url: '/api/auth/me',
        headers: { authorization: `Bearer ${trustedBody.token}` },
      });
      expect(postLogoutMe.statusCode).toBe(401);

      // Re-login after logout requires fresh Device Approval again
      const reloginRes = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: {
          username: testUsername,
          password: createBody.plainPassword,
        },
      });
      expect(reloginRes.statusCode).toBe(200);
      expect(JSON.parse(reloginRes.body).requireDeviceApproval).toBe(true);
      expect(JSON.parse(reloginRes.body).token).toBeUndefined();
    } else {
      expect(loginBody.error).toContain('No active projects');
    }

    // Clean up temporary test user & device sessions so DB stays clean
    const { prisma } = await import('../src/lib/prisma');
    await prisma.notification.deleteMany({ where: { recipientId: createBody.user.id } });
    await prisma.deviceSession.deleteMany({ where: { userId: createBody.user.id } });
    await prisma.auditLog.deleteMany({ where: { entityId: createBody.user.id } });
    await prisma.user.deleteMany({ where: { id: createBody.user.id } });
    await app.close();
  }, 30000);

  it('rejects non-admin from creating users', async () => {
    const { buildApp } = await import('../src/server');
    const app = await buildApp();

    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/users',
      headers: { authorization: 'Bearer jwt_session_staff' },
      payload: {
        username: 'hacker',
        fullName: 'Hacker',
        role: 'STAFF',
        mobile: '+919999999999',
        password: 'password123',
      },
    });

    expect(response.statusCode).toBe(403);
    await app.close();
  });

  it('rejects incorrect passwords with 401', async () => {
    const { buildApp } = await import('../src/server');
    const app = await buildApp();

    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        username: 'admin',
        password: 'wrongpassword',
      },
    });

    expect(response.statusCode).toBe(401);
    const body = JSON.parse(response.body);
    expect(body.error).toContain('Invalid username or password');
  });

  it('rejects unseeded/unknown username with 401', async () => {
    const { buildApp } = await import('../src/server');
    const app = await buildApp();

    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        username: 'unknown_person',
        password: 'somepassword',
      },
    });

    expect(response.statusCode).toBe(401);
  });

  it('enforces RBAC on project reassignments (401 unauth, 403 non-admin)', async () => {
    const { buildApp } = await import('../src/server');
    const app = await buildApp();

    const unauthRes = await app.inject({
      method: 'PUT',
      url: '/api/auth/users/user-123/assignments',
      payload: { projectIds: ['proj-1'] },
    });
    expect(unauthRes.statusCode).toBe(401);

    const staffRes = await app.inject({
      method: 'PUT',
      url: '/api/auth/users/user-123/assignments',
      headers: { authorization: 'Bearer mock-staff-token' },
      payload: { projectIds: ['proj-1'] },
    });
    expect(staffRes.statusCode).toBe(403);
  });

  it('enforces RBAC on user role updates (401 unauth, 403 non-admin)', async () => {
    const { buildApp } = await import('../src/server');
    const app = await buildApp();

    const unauthRes = await app.inject({
      method: 'PATCH',
      url: '/api/auth/users/user-123/role',
      payload: { role: 'CLIENT_LEADER' },
    });
    expect(unauthRes.statusCode).toBe(401);

    const staffRes = await app.inject({
      method: 'PATCH',
      url: '/api/auth/users/user-123/role',
      headers: { authorization: 'Bearer mock-staff-token' },
      payload: { role: 'CLIENT_LEADER' },
    });
    expect(staffRes.statusCode).toBe(403);
  });
});

