import Redis from 'ioredis';
import { config } from './config';
import { HotelOffer } from './types';

export const redis = new Redis(config.redisUrl, {
  maxRetriesPerRequest: 3,
  lazyConnect: true,
});

redis.on('error', (err) => {
  console.error('[Redis] Connection error:', err.message);
});

function hotelsKey(city: string): string {
  return `hotels:${city.trim().toLowerCase()}`;
}

function emptyCityKey(city: string): string {
  return `${hotelsKey(city)}:empty`;
}

/**
 * Save deduplicated hotel offers for a city into a Redis Sorted Set scored by price.
 */
export async function saveHotelsToRedis(city: string, offers: HotelOffer[]): Promise<void> {
  const key = hotelsKey(city);
  const emptyKey = emptyCityKey(city);
  const multi = redis.multi();

  multi.del(key);
  multi.del(emptyKey);

  if (offers.length > 0) {
    const zaddArgs: (string | number)[] = [];
    for (const offer of offers) {
      zaddArgs.push(offer.price, JSON.stringify(offer));
    }
    multi.zadd(key, ...zaddArgs);
    multi.expire(key, config.cacheTtlSeconds);
  } else {
    multi.set(emptyKey, '1', 'EX', config.cacheTtlSeconds);
  }

  await multi.exec();
}

/**
 * Check if a city already has cached results (including empty results) in Redis.
 */
export async function hasHotelsInRedis(city: string): Promise<boolean> {
  const count = await redis.exists(hotelsKey(city), emptyCityKey(city));
  return count > 0;
}

/**
 * Filter cached hotel offers by price range directly inside Redis using ZRANGEBYSCORE.
 */
export async function filterHotelsByPrice(
  city: string,
  minPrice?: number,
  maxPrice?: number
): Promise<HotelOffer[]> {
  const min = minPrice !== undefined ? minPrice : '-inf';
  const max = maxPrice !== undefined ? maxPrice : '+inf';

  const items = await redis.zrangebyscore(hotelsKey(city), min, max);
  return items.map((raw) => JSON.parse(raw) as HotelOffer);
}

/**
 * Check Redis connectivity for the /health endpoint.
 */
export async function checkRedisHealth(): Promise<{ status: 'up' | 'down'; error?: string }> {
  try {
    const pong = await redis.ping();
    return pong === 'PONG' ? { status: 'up' } : { status: 'down', error: `Unexpected ping: ${pong}` };
  } catch (err) {
    return { status: 'down', error: err instanceof Error ? err.message : String(err) };
  }
}

