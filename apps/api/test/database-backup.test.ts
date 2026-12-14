import { describe, expect, it, vi, beforeEach } from 'vitest';
import Fastify from 'fastify';
import { UserRole } from '@prisma/client';

const { mockPrisma, mockStorage, mockRunBackup } = vi.hoisted(() => ({
  mockPrisma: {
    studioSetting: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    databaseBackup: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
    auditLog: {
      create: vi.fn().mockResolvedValue({ id: 'audit-1' }),
    },
  },
  mockStorage: {
    isR2Enabled: vi.fn(() => false),
    saveFile: vi.fn().mockResolvedValue(undefined),
    readFile: vi.fn().mockResolvedValue(Buffer.from('mock-gz')),
    deleteFile: vi.fn().mockResolvedValue(undefined),
  },
  mockRunBackup: vi.fn().mockResolvedValue({
    id: 'bk-1',
    fileName: 'pronex_test.sql.gz',
    fileKey: 'backups/pronex_test.sql.gz',
    fileSizeBytes: 100,
    triggerType: 'AUTO',
    status: 'COMPLETED',
  }),
}));

vi.mock('../src/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('../src/services/storage.service', () => ({ storageService: mockStorage }));
vi.mock('../src/modules/backup/backup.service', () => ({
  BackupConflictError: class BackupConflictError extends Error {},
  runDatabaseBackup: mockRunBackup,
}));
vi.mock('../src/lib/auth-guard', () => ({
  resolveUserFromRequest: async (req: any) => {
    const auth = req.headers.authorization || '';
    if (auth.includes('admin')) {
      return { id: 'admin-1', role: UserRole.ADMIN, username: 'admin', fullName: 'Admin', status: 'ACTIVE' };
    }
    if (auth.includes('staff')) {
      return { id: 'staff-1', role: UserRole.STAFF, username: 'staff', fullName: 'Staff', status: 'ACTIVE' };
    }
    return null;
  },
}));

import { backupRoutes } from '../src/modules/backup/backup.controller';
import { processAutoBackupTick } from '../src/modules/backup/backup.scheduler';

describe('Automated Database Backup System (7-day interval, 10 retention, Admin-only RBAC)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('processAutoBackupTick respects autoBackupEnabled and 7-day interval', async () => {
    const now = new Date('2026-12-14T12:00:00.000Z');

    mockPrisma.studioSetting.findUnique.mockResolvedValue({
      autoBackupEnabled: false,
      backupIntervalDays: 7,
      lastAutoBackupAt: null,
    });
    expect(await processAutoBackupTick(now)).toBe(false);
    expect(mockRunBackup).not.toHaveBeenCalled();

    const threeDaysAgo = new Date(now.getTime() - 3 * 86_400_000);
    mockPrisma.studioSetting.findUnique.mockResolvedValue({
      autoBackupEnabled: true,
      backupIntervalDays: 7,
      lastAutoBackupAt: threeDaysAgo,
    });
    expect(await processAutoBackupTick(now)).toBe(false);
    expect(mockRunBackup).not.toHaveBeenCalled();

    const eightDaysAgo = new Date(now.getTime() - 8 * 86_400_000);
    mockPrisma.studioSetting.findUnique.mockResolvedValue({
      autoBackupEnabled: true,
      backupIntervalDays: 7,
      lastAutoBackupAt: eightDaysAgo,
    });
    expect(await processAutoBackupTick(now)).toBe(true);
    expect(mockRunBackup).toHaveBeenCalledWith({ triggerType: 'AUTO' });
  });

  it('RBAC: blocks STAFF and unauthenticated users from /api/backups endpoints', async () => {
    const app = Fastify();
    await app.register(backupRoutes);

    const unauth = await app.inject({ method: 'GET', url: '/api/backups' });
    expect(unauth.statusCode).toBe(401);

    const staffGet = await app.inject({
      method: 'GET',
      url: '/api/backups',
      headers: { authorization: 'Bearer staff-token' },
    });
    expect(staffGet.statusCode).toBe(403);

    const staffTrigger = await app.inject({
      method: 'POST',
      url: '/api/backups/trigger',
      headers: { authorization: 'Bearer staff-token' },
    });
    expect(staffTrigger.statusCode).toBe(403);

    mockPrisma.databaseBackup.findMany.mockResolvedValue([]);
    const adminGet = await app.inject({
      method: 'GET',
      url: '/api/backups',
      headers: { authorization: 'Bearer admin-token' },
    });
    expect(adminGet.statusCode).toBe(200);

    await app.close();
  });
});
