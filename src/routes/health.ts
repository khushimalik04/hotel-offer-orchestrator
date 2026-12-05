import { Router, Request, Response } from 'express';
import { config } from '../config';
import { checkRedisHealth } from '../redis';
import { checkTemporalHealth } from '../temporal/client';

interface DependencyHealth {
  status: 'up' | 'down';
  httpStatus?: number;
  error?: string;
}

async function checkSupplierHealth(endpointPath: string): Promise<DependencyHealth> {
  const url = new URL(endpointPath, config.supplierBaseUrl).toString();
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
    if (response.ok) {
      return { status: 'up', httpStatus: response.status };
    }
    return { status: 'down', httpStatus: response.status, error: `HTTP ${response.status}` };
  } catch (err) {
    return { status: 'down', error: err instanceof Error ? err.message : String(err) };
  }
}

export const healthRouter = Router();

healthRouter.get('/health', async (_req: Request, res: Response): Promise<void> => {
  const [supplierA, supplierB, redisHealth, temporalHealth] = await Promise.all([
    checkSupplierHealth('/supplierA/hotels'),
    checkSupplierHealth('/supplierB/hotels'),
    checkRedisHealth(),
    checkTemporalHealth(),
  ]);

  const allUp =
    supplierA.status === 'up' &&
    supplierB.status === 'up' &&
    redisHealth.status === 'up' &&
    temporalHealth.status === 'up';

  res.status(allUp ? 200 : 503).json({
    status: allUp ? 'ok' : 'degraded',
    suppliers: {
      supplierA,
      supplierB,
    },
    redis: redisHealth,
    temporal: temporalHealth,
  });
});

