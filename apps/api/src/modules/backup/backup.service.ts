import { spawn } from 'child_process';
import zlib from 'zlib';
import { prisma } from '../../lib/prisma';
import { storageService } from '../../services/storage.service';

const RUNNING_BACKUP_LOCK_WINDOW_MS = 30 * 60 * 1000;
const DEFAULT_BACKUP_RETENTION_COUNT = 10;

export class BackupConflictError extends Error {
  readonly statusCode = 409;

  constructor(message = 'A database backup is already running.') {
    super(message);
    this.name = 'BackupConflictError';
  }
}

export interface RunDatabaseBackupOptions {
  triggerType: 'AUTO' | 'MANUAL';
  triggeredById?: string;
}

const PRISMA_ONLY_QUERY_PARAMS = ['schema', 'pgbouncer', 'connection_limit', 'pool_timeout'] as const;

export function sanitizePgDumpUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  for (const param of PRISMA_ONLY_QUERY_PARAMS) {
    parsed.searchParams.delete(param);
  }
  return parsed.toString();
}

function runPgDumpGzipped(databaseUrl: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const sanitizedUrl = sanitizePgDumpUrl(databaseUrl);
    const child = spawn(
      'pg_dump',
      ['--no-owner', '--no-acl', '--clean', '--if-exists', sanitizedUrl],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );

    const gzip = zlib.createGzip();
    const chunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let settled = false;
    let processExited = false;
    let exitCode: number | null = null;
    let streamEnded = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      gzip.destroy();
      if (!child.killed) {
        child.kill('SIGTERM');
      }
      reject(err);
    };

    const maybeFinish = () => {
      if (settled || !processExited || !streamEnded) return;
      if (exitCode !== 0) {
        const stderrText = Buffer.concat(stderrChunks).toString('utf8').trim();
        fail(new Error(stderrText || `pg_dump exited with code ${exitCode}`));
        return;
      }
      settled = true;
      resolve(Buffer.concat(chunks));
    };

    child.stderr.on('data', (chunk: Buffer) => {
      stderrChunks.push(chunk);
    });

    child.on('error', (err) => {
      fail(err instanceof Error ? err : new Error(String(err)));
    });

    gzip.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });

    gzip.on('error', (err) => {
      fail(err instanceof Error ? err : new Error(String(err)));
    });

    gzip.on('end', () => {
      streamEnded = true;
      maybeFinish();
    });

    child.on('close', (code) => {
      processExited = true;
      exitCode = code;
      maybeFinish();
    });

    child.stdout.pipe(gzip);
  });
}

async function pruneOldBackups(retentionCount: number): Promise<void> {
  const keepCount = Math.max(1, retentionCount);
  const staleBackups = await prisma.databaseBackup.findMany({
    where: { status: 'COMPLETED' },
    orderBy: { createdAt: 'desc' },
    skip: keepCount,
    select: { id: true, fileKey: true },
  });

  for (const backup of staleBackups) {
    await storageService.deleteFile(backup.fileKey);
    await prisma.databaseBackup.delete({ where: { id: backup.id } });
  }
}

export async function runDatabaseBackup(options: RunDatabaseBackupOptions) {
  const lockCutoff = new Date(Date.now() - RUNNING_BACKUP_LOCK_WINDOW_MS);
  const activeBackup = await prisma.databaseBackup.findFirst({
    where: {
      status: 'RUNNING',
      createdAt: { gte: lockCutoff },
    },
    select: { id: true },
  });

  if (activeBackup) {
    throw new BackupConflictError('A database backup is already in progress. Please wait before starting another.');
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fileName = `pronex_${timestamp}.sql.gz`;
  const fileKey = `backups/${fileName}`;

  const backupRecord = await prisma.databaseBackup.create({
    data: {
      fileName,
      fileKey,
      triggerType: options.triggerType,
      status: 'RUNNING',
      triggeredById: options.triggeredById ?? null,
    },
  });

  try {
    const databaseUrl = process.env.DATABASE_URL?.trim();
    if (!databaseUrl) {
      throw new Error('DATABASE_URL environment variable is not configured.');
    }

    const gzipBuffer = await runPgDumpGzipped(databaseUrl);
    const saved = await storageService.saveFile(fileKey, gzipBuffer);
    const completedAt = new Date();

    const completed = await prisma.databaseBackup.update({
      where: { id: backupRecord.id },
      data: {
        status: 'COMPLETED',
        fileSizeBytes: saved.sizeBytes,
        completedAt,
      },
    });

    if (options.triggerType === 'AUTO') {
      await prisma.studioSetting.upsert({
        where: { id: 'singleton' },
        create: {
          id: 'singleton',
          lastAutoBackupAt: completedAt,
        },
        update: {
          lastAutoBackupAt: completedAt,
        },
      });
    }

    const studioSettings = await prisma.studioSetting.findUnique({
      where: { id: 'singleton' },
      select: { backupRetentionCount: true },
    });
    await pruneOldBackups(studioSettings?.backupRetentionCount ?? DEFAULT_BACKUP_RETENTION_COUNT);

    return completed;
  } catch (err: any) {
    const errorMessage = String(err?.message || err || 'Database backup failed').slice(0, 1000);
    await prisma.databaseBackup.update({
      where: { id: backupRecord.id },
      data: {
        status: 'FAILED',
        errorMessage,
        completedAt: new Date(),
      },
    });
    throw err;
  }
}
