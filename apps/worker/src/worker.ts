import { Worker, Job } from 'bullmq';
import IORedis from 'ioredis';
import { processCadFile, CadJobData } from './processors/cad.processor';
import {
  configureVapid,
  processPushJob,
  PushPayload,
  PushSubscriptionData,
} from './processors/push.processor';

const PUSH_SUBS_PREFIX = 'push:subs:';

export async function startWorker() {
  console.log('ProNex-ArchAI Background Worker initialized.');

  const vapidReady = configureVapid();
  if (!vapidReady) {
    console.warn('[Worker] VAPID keys not configured; Web Push delivery will fail until VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are set.');
  }

  const redisUrl = process.env.REDIS_URL;
  let connection: IORedis | null = null;
  let pushWorker: Worker<PushPayload> | null = null;
  let cadWorker: Worker<CadJobData> | null = null;

  if (redisUrl && redisUrl.startsWith('redis') && process.env.NODE_ENV !== 'test') {
    connection = new IORedis(redisUrl, { maxRetriesPerRequest: null });

    const deleteExpiredSubscription = async (recipientId: string, endpoint: string) => {
      if (!connection) return;
      await connection.hdel(`${PUSH_SUBS_PREFIX}${recipientId}`, endpoint);
      console.info(`[Worker] Removed expired push subscription for ${recipientId}: ${endpoint}`);
    };

    pushWorker = new Worker<PushPayload>(
      'push-retry-queue',
      async (job: Job<PushPayload>) => {
        const payload = { ...job.data, attempt: job.attemptsMade };
        if (payload.subscription?.endpoint) {
          return processPushJob(payload, {
            throwOnTransientError: true,
            onExpiredSubscription: deleteExpiredSubscription,
          });
        }

        if (!connection) {
          return processPushJob(payload, { throwOnTransientError: true });
        }

        const rawSubs = await connection.hgetall(`${PUSH_SUBS_PREFIX}${payload.recipientId}`);
        const subscriptions = Object.values(rawSubs).map(
          (entry) => JSON.parse(entry) as PushSubscriptionData
        );

        const results = [];
        for (const subscription of subscriptions) {
          results.push(
            await processPushJob(
              { ...payload, subscription },
              {
                throwOnTransientError: true,
                onExpiredSubscription: deleteExpiredSubscription,
              }
            )
          );
        }
        return results;
      },
      { connection }
    );

    pushWorker.on('failed', (job, err) => {
      console.error(`[Worker] push-retry-queue job ${job?.id} failed (attempt ${job?.attemptsMade}):`, err.message);
    });

    cadWorker = new Worker<CadJobData>(
      'cad-preview-queue',
      async (job: Job<CadJobData>) => {
        const result = await processCadFile({ data: job.data });
        if (result.status === 'FAILED') {
          throw new Error(result.error || 'CAD processing failed');
        }
        return result;
      },
      { connection }
    );

    cadWorker.on('failed', (job, err) => {
      console.error(`[Worker] cad-preview-queue job ${job?.id} failed:`, err.message);
    });

    console.log('Listening to queues: push-retry-queue, cad-preview-queue...');
  } else {
    console.log('REDIS_URL not configured or test mode; BullMQ workers idle.');
  }

  const shutdown = async () => {
    await Promise.all([
      pushWorker?.close(),
      cadWorker?.close(),
    ]);
    if (connection) {
      await connection.quit();
      connection = null;
    }
  };

  if (require.main === module) {
    const handleSignal = async (signal: string) => {
      console.log(`[Worker] Received ${signal}, shutting down gracefully...`);
      await shutdown();
      process.exit(0);
    };
    process.once('SIGTERM', () => void handleSignal('SIGTERM'));
    process.once('SIGINT', () => void handleSignal('SIGINT'));
  }

  return {
    status: 'RUNNING',
    queues: ['cad-preview-queue', 'push-retry-queue', 'work-update-reminders'],
    shutdown,
  };
}

if (require.main === module) {
  startWorker()
    .then(() => {
      // Keep worker process alive in container
      setInterval(() => {}, 60_000);
    })
    .catch((err) => {
      console.error('Worker failed to start:', err);
      process.exit(1);
    });
}
