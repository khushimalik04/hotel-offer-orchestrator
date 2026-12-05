import { Router, Request, Response } from 'express';
import { filterHotelsByPrice, hasHotelsInRedis, saveHotelsToRedis } from '../redis';
import { runHotelAggregatorWorkflow } from '../temporal/client';

function parseOptionalPrice(value: unknown): number | undefined | null {
  if (value === undefined || value === '') {
    return undefined;
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) {
    return null;
  }
  return num;
}

export const hotelsRouter = Router();

hotelsRouter.get('/api/hotels', async (req: Request, res: Response): Promise<void> => {
  const city = typeof req.query.city === 'string' ? req.query.city.trim() : '';
  if (!city) {
    res.status(400).json({ error: 'Query parameter "city" is required' });
    return;
  }

  const minPrice = parseOptionalPrice(req.query.minPrice);
  const maxPrice = parseOptionalPrice(req.query.maxPrice);

  if (minPrice === null || maxPrice === null) {
    res.status(400).json({ error: 'minPrice and maxPrice must be valid non-negative numbers' });
    return;
  }

  if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) {
    res.status(400).json({ error: 'minPrice cannot be greater than maxPrice' });
    return;
  }

  const failParam = typeof req.query.failSupplier === 'string'
    ? req.query.failSupplier.trim().toUpperCase()
    : undefined;
  const failSupplier = failParam === 'A' || failParam === 'B' ? failParam : undefined;

  const hasPriceFilter = minPrice !== undefined || maxPrice !== undefined;

  try {
    if (!hasPriceFilter) {
      const offers = await runHotelAggregatorWorkflow(city, failSupplier);
      await saveHotelsToRedis(city, offers);
      res.json(offers);
      return;
    }

    const cached = await hasHotelsInRedis(city);
    if (!cached || failSupplier) {
      const offers = await runHotelAggregatorWorkflow(city, failSupplier);
      await saveHotelsToRedis(city, offers);
    }

    const filteredOffers = await filterHotelsByPrice(city, minPrice, maxPrice);
    res.json(filteredOffers);
  } catch (err) {
    console.error('[GET /api/hotels] Error:', err);
    res.status(502).json({
      error: 'Failed to aggregate hotel offers',
      details: err instanceof Error ? err.message : String(err),
    });
  }
});

