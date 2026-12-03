import { describe, it, expect } from 'vitest';
import { isMainAdminAccount } from '../src/modules/auth/auth.controller';

describe('Self-Delete Account & Main Admin Protection Helpers', () => {
  it('identifies only the seeded "admin" ADMIN account as the fixed Main Admin', () => {
    expect(isMainAdminAccount({ username: 'admin', role: 'ADMIN' })).toBe(true);
    expect(isMainAdminAccount({ username: 'ADMIN', role: 'ADMIN' })).toBe(true);
    expect(isMainAdminAccount({ username: ' admin ', role: 'ADMIN' })).toBe(true);

    // Secondary Admins and other roles are NOT the fixed Main Admin and can self-delete
    expect(isMainAdminAccount({ username: 'kamaladmin_745', role: 'ADMIN' })).toBe(false);
    expect(isMainAdminAccount({ username: 'admin', role: 'STAFF' })).toBe(false);
    expect(isMainAdminAccount({ username: 'priya_staff', role: 'STAFF' })).toBe(false);
    expect(isMainAdminAccount({ username: 'client_lead', role: 'CLIENT_LEADER' })).toBe(false);
    expect(isMainAdminAccount({ username: 'client_view', role: 'CLIENT_VIEWER' })).toBe(false);
  });
});
