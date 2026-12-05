import { NativeConnection, Worker } from '@temporalio/worker';
import { config, getTemporalConnectionOptions } from '../config';
import * as activities from './activities';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Connects to Temporal (retrying briefly while Temporal boots) and runs the worker.
 */
export async function startTemporalWorker(): Promise<Worker> {
  const maxAttempts = 15;
  let connection: NativeConnection | undefined;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      connection = await NativeConnection.connect(getTemporalConnectionOptions());
      break;
    } catch (err) {
      if (attempt === maxAttempts) {
        throw err;
      }
      console.warn(
        `[Temporal Worker] Waiting for Temporal at ${config.temporalAddress} (attempt ${attempt}/${maxAttempts})...`
      );
      await sleep(2000);
    }
  }

  const worker = await Worker.create({
    connection: connection!,
    namespace: config.temporalNamespace,
    taskQueue: config.temporalTaskQueue,
    workflowsPath: require.resolve('./workflows'),
    activities,
  });

  // Run worker loop in the background and log fatal errors
  worker.run().catch((err) => {
    console.error('[Temporal Worker] Stopped with error:', err);
  });

  console.log(`[Temporal Worker] Listening on task queue "${config.temporalTaskQueue}"`);
  return worker;
}

