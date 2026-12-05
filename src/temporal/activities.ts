import { log } from '@temporalio/activity';
import { config } from '../config';
import { SupplierHotel } from '../types';

async function fetchFromSupplier(
  supplierLabel: string,
  endpointPath: string,
  city: string,
  simulateFailure = false
): Promise<SupplierHotel[]> {
  const url = new URL(endpointPath, config.supplierBaseUrl);
  url.searchParams.set('city', city);
  if (simulateFailure) {
    url.searchParams.set('fail', 'true');
  }

  log.info('Fetching hotels from supplier', { supplier: supplierLabel, city, url: url.toString() });

  const response = await fetch(url.toString(), {
    signal: AbortSignal.timeout(4000),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    const message = `${supplierLabel} returned HTTP ${response.status}${body ? `: ${body}` : ''}`;
    log.error('Supplier request failed', { supplier: supplierLabel, status: response.status });
    throw new Error(message);
  }

  const hotels = (await response.json()) as SupplierHotel[];
  log.info('Received hotels from supplier', { supplier: supplierLabel, count: hotels.length });
  return hotels;
}

export async function fetchSupplierA(city: string, simulateFailure = false): Promise<SupplierHotel[]> {
  return fetchFromSupplier('Supplier A', '/supplierA/hotels', city, simulateFailure);
}

export async function fetchSupplierB(city: string, simulateFailure = false): Promise<SupplierHotel[]> {
  return fetchFromSupplier('Supplier B', '/supplierB/hotels', city, simulateFailure);
}

