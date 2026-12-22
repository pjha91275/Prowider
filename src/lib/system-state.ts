import type { ClientSession } from 'mongoose';
import { SystemState } from '@/models';

/**
 * Atomically increments the global database version counter.
 * Connected SSE streams and smart dashboard polls watch this version number
 * so all open browser tabs refresh automatically on any state change
 * (compatible with Vercel serverless & MongoDB without external brokers).
 */
export async function bumpSystemVersion(
  eventType: string,
  session?: ClientSession | null
): Promise<number> {
  const doc = await SystemState.findOneAndUpdate(
    { key: 'global' },
    {
      $inc: { version: 1 },
      $set: {
        lastEventType: eventType,
        lastEventAt: new Date(),
      },
    },
    {
      new: true,
      upsert: true,
      session: session ?? undefined,
    }
  );
  return doc?.version ?? 1;
}

export async function getSystemVersion(): Promise<{
  version: number;
  lastEventType: string;
  lastEventAt: string;
}> {
  const doc = await SystemState.findOne({ key: 'global' }).lean();
  if (!doc) {
    return {
      version: 1,
      lastEventType: 'init',
      lastEventAt: new Date().toISOString(),
    };
  }
  return {
    version: doc.version,
    lastEventType: doc.lastEventType,
    lastEventAt: doc.lastEventAt.toISOString(),
  };
}
