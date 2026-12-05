import express from 'express';
import swaggerUi from 'swagger-ui-express';
import { config } from './config';
import { redis } from './redis';
import { healthRouter } from './routes/health';
import { hotelsRouter } from './routes/hotels';
import { suppliersRouter } from './routes/suppliers';
import { swaggerSpec } from './swagger';
import { startTemporalWorker } from './temporal/worker';

async function bootstrap(): Promise<void> {
  const app = express();
  app.use(express.json());

  app.get('/api-docs.json', (_req, res) => {
    res.json(swaggerSpec);
  });
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

  app.use(suppliersRouter);
  app.use(hotelsRouter);
  app.use(healthRouter);

  try {
    await redis.connect();
    console.log('[Redis] Connected');
  } catch (err) {
    console.warn('[Redis] Initial connect failed (will retry on demand):', err);
  }

  app.listen(config.port, () => {
    console.log(`[Server] Listening on http://localhost:${config.port}`);
    console.log(`[Swagger] UI available at http://localhost:${config.port}/api-docs`);
  });

  startTemporalWorker().catch((err) => {
    console.error('[Temporal Worker] Failed to connect:', err instanceof Error ? err.message : err);
  });
}

bootstrap().catch((err) => {
  console.error('[Bootstrap] Fatal startup error:', err);
  process.exit(1);
});

