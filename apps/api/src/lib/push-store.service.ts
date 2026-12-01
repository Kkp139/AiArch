import IORedis from 'ioredis';

export interface PushSubscriptionData {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

const REDIS_KEY_PREFIX = 'push:subs:';

export class PushStoreService {
  private redis: IORedis | null = null;
  private isRedisEnabled = false;
  private memoryStore = new Map<string, Map<string, PushSubscriptionData>>();

  constructor() {
    this.initRedis();
  }

  private initRedis(): void {
    const redisUrl = process.env.REDIS_URL;
    if (redisUrl && redisUrl.startsWith('redis') && process.env.NODE_ENV !== 'test') {
      try {
        this.redis = new IORedis(redisUrl, { maxRetriesPerRequest: null });
        this.isRedisEnabled = true;
      } catch (err) {
        console.warn('[PushStoreService] Redis initialization failed, falling back to in-memory store:', err);
        this.redis = null;
        this.isRedisEnabled = false;
      }
    }
  }

  private getRedisKey(userId: string): string {
    return `${REDIS_KEY_PREFIX}${userId}`;
  }

  private saveInMemory(userId: string, subscription: PushSubscriptionData): void {
    let userSubs = this.memoryStore.get(userId);
    if (!userSubs) {
      userSubs = new Map<string, PushSubscriptionData>();
      this.memoryStore.set(userId, userSubs);
    }
    userSubs.set(subscription.endpoint, subscription);
  }

  async saveSubscription(userId: string, subscription: PushSubscriptionData): Promise<void> {
    if (this.redis && this.isRedisEnabled) {
      try {
        await this.redis.hset(
          this.getRedisKey(userId),
          subscription.endpoint,
          JSON.stringify(subscription)
        );
        return;
      } catch (err) {
        console.warn('[PushStoreService] Redis save failed, falling back to in-memory store:', err);
      }
    }
    this.saveInMemory(userId, subscription);
  }

  async removeSubscription(userId: string, endpoint: string): Promise<boolean> {
    if (this.redis && this.isRedisEnabled) {
      try {
        const deleted = await this.redis.hdel(this.getRedisKey(userId), endpoint);
        return deleted > 0;
      } catch (err) {
        console.warn('[PushStoreService] Redis remove failed, falling back to in-memory store:', err);
      }
    }
    const userSubs = this.memoryStore.get(userId);
    if (!userSubs) return false;
    const deleted = userSubs.delete(endpoint);
    if (userSubs.size === 0) {
      this.memoryStore.delete(userId);
    }
    return deleted;
  }

  async getSubscriptions(userId: string): Promise<PushSubscriptionData[]> {
    if (this.redis && this.isRedisEnabled) {
      try {
        const raw = await this.redis.hgetall(this.getRedisKey(userId));
        return Object.values(raw).map((entry) => JSON.parse(entry) as PushSubscriptionData);
      } catch (err) {
        console.warn('[PushStoreService] Redis read failed, falling back to in-memory store:', err);
      }
    }
    const userSubs = this.memoryStore.get(userId);
    return userSubs ? Array.from(userSubs.values()) : [];
  }

  async clearAll(): Promise<void> {
    this.memoryStore.clear();
  }

  async close(): Promise<void> {
    if (this.redis) {
      await this.redis.quit();
      this.redis = null;
      this.isRedisEnabled = false;
    }
  }
}

export const pushStoreService = new PushStoreService();
