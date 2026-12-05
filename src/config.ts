const port = Number(process.env.PORT) || 3000;
const temporalApiKey = process.env.TEMPORAL_API_KEY || undefined;
const temporalTls = process.env.TEMPORAL_TLS === 'true' || Boolean(temporalApiKey);

export const config = {
  port,
  redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',
  temporalAddress: process.env.TEMPORAL_ADDRESS || 'localhost:7233',
  temporalNamespace: process.env.TEMPORAL_NAMESPACE || 'default',
  temporalTaskQueue: process.env.TEMPORAL_TASK_QUEUE || 'hotel-offers',
  temporalApiKey,
  temporalTls,
  supplierBaseUrl: process.env.SUPPLIER_BASE_URL || `http://localhost:${port}`,
  cacheTtlSeconds: Number(process.env.CACHE_TTL_SECONDS) || 300,
};

export function getTemporalConnectionOptions() {
  return {
    address: config.temporalAddress,
    ...(config.temporalTls ? { tls: true } : {}),
    ...(config.temporalApiKey ? { apiKey: config.temporalApiKey } : {}),
  };
}
