import { prisma } from '../../lib/prisma';
import { runDatabaseBackup } from './backup.service';

const BACKUP_CHECK_INTERVAL_MS = 30 * 60 * 1000;
const DAY_MS = 86_400_000;

let backupTickInFlight = false;

export async function processAutoBackupTick(now: Date = new Date()): Promise<boolean> {
  if (backupTickInFlight) return false;
  backupTickInFlight = true;
  try {
    const settings = await prisma.studioSetting.findUnique({
      where: { id: 'singleton' },
      select: {
        autoBackupEnabled: true,
        backupIntervalDays: true,
        lastAutoBackupAt: true,
      },
    });

    const autoBackupEnabled = settings?.autoBackupEnabled ?? true;
    if (!autoBackupEnabled) return false;

    const intervalDays = Math.max(1, settings?.backupIntervalDays ?? 7);
    const intervalMs = intervalDays * DAY_MS;
    const lastRunMs = settings?.lastAutoBackupAt ? settings.lastAutoBackupAt.getTime() : 0;

    if (now.getTime() - lastRunMs < intervalMs) {
      return false;
    }

    await runDatabaseBackup({ triggerType: 'AUTO' });
    return true;
  } finally {
    backupTickInFlight = false;
  }
}

export function startBackupScheduler(): NodeJS.Timeout | null {
  if (process.env.NODE_ENV === 'test') return null;

  const timer = setInterval(() => {
    processAutoBackupTick().catch((err) => {
      console.error('[BackupScheduler] Tick error:', err);
    });
  }, BACKUP_CHECK_INTERVAL_MS);

  if (typeof timer.unref === 'function') {
    timer.unref();
  }
  return timer;
}
