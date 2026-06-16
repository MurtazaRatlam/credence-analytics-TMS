import Redis from 'ioredis';
import { config } from './index';

let redisClient: Redis | null = null;

export function getRedis(): Redis {
  if (!redisClient) {
    redisClient = new Redis({
      host: config.redis.host,
      port: config.redis.port,
      maxRetriesPerRequest: null, // required by BullMQ
    });
  }
  return redisClient;
}

export async function cacheGet(key: string): Promise<string | null> {
  try {
    return await getRedis().get(key);
  } catch {
    return null;
  }
}

export async function cacheSet(key: string, value: string, ttlSeconds = 60): Promise<void> {
  try {
    await getRedis().set(key, value, 'EX', ttlSeconds);
  } catch {
    // cache miss is fine, don't break the request
  }
}

export async function cacheDel(key: string): Promise<void> {
  try {
    await getRedis().del(key);
  } catch {
    // noop
  }
}
