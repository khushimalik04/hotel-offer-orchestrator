import { ApplicationFailure, log, proxyActivities } from '@temporalio/workflow';
import type * as activities from './activities';
import type { HotelOffer, SupplierHotel } from '../types';

const { fetchSupplierA, fetchSupplierB } = proxyActivities<typeof activities>({
  startToCloseTimeout: '5 seconds',
  retry: {
    maximumAttempts: 2,
    initialInterval: '300ms',
    maximumInterval: '1 second',
  },
});

export interface HotelWorkflowInput {
  city: string;
  failSupplier?: 'A' | 'B';
}

export interface TaggedHotelOffer {
  supplier: string;
  hotel: SupplierHotel;
}

/**
 * Deduplicates hotel offers by name (case-insensitive), selecting the lowest price.
 */
export function deduplicateOffers(taggedOffers: TaggedHotelOffer[]): HotelOffer[] {
  const bestByName = new Map<string, HotelOffer>();

  for (const { supplier, hotel } of taggedOffers) {
    const key = hotel.name.trim().toLowerCase();
    const candidate: HotelOffer = {
      name: hotel.name,
      price: hotel.price,
      supplier,
      commissionPct: hotel.commissionPct,
    };

    const existing = bestByName.get(key);
    if (!existing || candidate.price < existing.price) {
      bestByName.set(key, candidate);
    }
  }

  return Array.from(bestByName.values());
}

/**
 * Orchestrates parallel supplier queries, logs partial failures, and deduplicates
 * hotel listings by keeping the lowest price per hotel name.
 */
export async function hotelAggregatorWorkflow(input: HotelWorkflowInput): Promise<HotelOffer[]> {
  const { city, failSupplier } = input;
  log.info('Starting hotel aggregator workflow', { city, failSupplier });

  const [resultA, resultB] = await Promise.allSettled([
    fetchSupplierA(city, failSupplier === 'A'),
    fetchSupplierB(city, failSupplier === 'B'),
  ]);

  if (resultA.status === 'rejected' && resultB.status === 'rejected') {
    log.error('Both suppliers failed', {
      supplierAError: String(resultA.reason),
      supplierBError: String(resultB.reason),
    });
    throw ApplicationFailure.nonRetryable('All hotel suppliers are unavailable');
  }

  const taggedOffers: TaggedHotelOffer[] = [];

  if (resultA.status === 'fulfilled') {
    for (const hotel of resultA.value) {
      taggedOffers.push({ supplier: 'Supplier A', hotel });
    }
  } else {
    log.warn('Supplier A failed; continuing with Supplier B only', {
      error: String(resultA.reason),
    });
  }

  if (resultB.status === 'fulfilled') {
    for (const hotel of resultB.value) {
      taggedOffers.push({ supplier: 'Supplier B', hotel });
    }
  } else {
    log.warn('Supplier B failed; continuing with Supplier A only', {
      error: String(resultB.reason),
    });
  }

  const offers = deduplicateOffers(taggedOffers);
  log.info('Completed hotel deduplication', { city, totalOffers: offers.length });
  return offers;
}

