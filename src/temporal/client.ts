import { Client, Connection } from '@temporalio/client';
import { config, getTemporalConnectionOptions } from '../config';
import { HotelOffer } from '../types';
import { hotelAggregatorWorkflow } from './workflows';

let clientPromise: Promise<Client> | null = null;

async function getTemporalClient(): Promise<Client> {
  if (!clientPromise) {
    clientPromise = Connection.connect(getTemporalConnectionOptions())
      .then((connection) => new Client({ connection, namespace: config.temporalNamespace }))
      .catch((err) => {
        clientPromise = null;
        throw err;
      });
  }
  return clientPromise;
}

export async function runHotelAggregatorWorkflow(
  city: string,
  failSupplier?: 'A' | 'B'
): Promise<HotelOffer[]> {
  const client = await getTemporalClient();
  const safeCity = city.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-');
  const workflowId = `hotel-offers-${safeCity}-${Date.now()}`;

  return client.workflow.execute(hotelAggregatorWorkflow, {
    taskQueue: config.temporalTaskQueue,
    workflowId,
    args: [{ city, failSupplier }],
  });
}

export async function checkTemporalHealth(): Promise<{ status: 'up' | 'down'; error?: string }> {
  try {
    const client = await getTemporalClient();
    await client.connection.workflowService.getSystemInfo({});
    return { status: 'up' };
  } catch (err) {
    return { status: 'down', error: err instanceof Error ? err.message : String(err) };
  }
}

