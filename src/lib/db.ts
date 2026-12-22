import mongoose from 'mongoose';

interface MongooseCache {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
  indexesEnsured: boolean;
}

declare global {
  var __mongooseCache: MongooseCache | undefined;
}

const cached: MongooseCache = global.__mongooseCache ?? {
  conn: null,
  promise: null,
  indexesEnsured: false,
};
global.__mongooseCache = cached;

export function isMongoConfigured(): boolean {
  return Boolean(process.env.MONGODB_URI && process.env.MONGODB_URI.trim().length > 0);
}

/**
 * Serverless-safe cached Mongoose connection for Next.js API routes & scripts.
 * Never connects at module import time so `next build` works cleanly without env secrets.
 */
export async function connectDB(): Promise<typeof mongoose> {
  if (cached.conn && mongoose.connection.readyState === 1) {
    return cached.conn;
  }

  const uri = process.env.MONGODB_URI;
  if (!uri || uri.trim().length === 0) {
    throw new Error(
      'MONGODB_URI environment variable is not set. Please configure a MongoDB connection string in .env.local or your deployment environment.'
    );
  }

  if (!cached.promise) {
    const dbName = process.env.MONGODB_DB_NAME?.trim() || undefined;
    cached.promise = mongoose
      .connect(uri, {
        dbName,
        bufferCommands: false,
        maxPoolSize: 20,
        serverSelectionTimeoutMS: 10_000,
        socketTimeoutMS: 45_000,
      })
      .then((m) => m)
      .catch((err) => {
        cached.promise = null;
        throw err;
      });
  }

  cached.conn = await cached.promise;
  return cached.conn;
}

/**
 * Helper to detect MongoDB duplicate key errors (code 11000).
 */
export function isDuplicateKeyError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: number; message?: string; cause?: { code?: number } };
  return (
    e.code === 11000 ||
    e.cause?.code === 11000 ||
    (typeof e.message === 'string' && e.message.includes('E11000'))
  );
}

/**
 * Helper to detect MongoDB transient transaction / write conflict errors
 * that are safe to retry when many concurrent requests hit the same documents.
 */
export function isTransientTransactionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as {
    code?: number;
    errorLabels?: string[];
    hasErrorLabel?: (label: string) => boolean;
    message?: string;
  };
  if (typeof e.hasErrorLabel === 'function') {
    if (
      e.hasErrorLabel('TransientTransactionError') ||
      e.hasErrorLabel('UnknownTransactionCommitResult')
    ) {
      return true;
    }
  }
  if (Array.isArray(e.errorLabels)) {
    if (
      e.errorLabels.includes('TransientTransactionError') ||
      e.errorLabels.includes('UnknownTransactionCommitResult')
    ) {
      return true;
    }
  }
  // WriteConflict (112), LockTimeout (24), InterruptedDueToReplStateChange (11602)
  return e.code === 112 || e.code === 24 || e.code === 11602;
}

/**
 * Runs a callback inside a MongoDB multi-document ACID transaction when enabled
 * (default true), with bounded jittered retries on WriteConflict errors so
 * 20+ simultaneous requests resolve deterministically without losing consistency.
 */
export async function withMongoTransaction<T>(
  useTransactions: boolean,
  fn: (session: mongoose.ClientSession | null) => Promise<T>,
  maxRetries = 12
): Promise<T> {
  if (!useTransactions) {
    return fn(null);
  }

  let attempt = 0;
  while (true) {
    attempt += 1;
    const session = await mongoose.startSession();
    try {
      let result!: T;
      await session.withTransaction(
        async () => {
          result = await fn(session);
        },
        {
          readConcern: { level: 'snapshot' },
          writeConcern: { w: 'majority' },
          readPreference: 'primary',
        }
      );
      return result;
    } catch (err) {
      // Never retry unique-key violations or business errors
      if (isDuplicateKeyError(err) || !isTransientTransactionError(err) || attempt >= maxRetries) {
        throw err;
      }
      const backoffMs = Math.min(250, 20 * attempt) + Math.floor(Math.random() * 60);
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
    } finally {
      await session.endSession();
    }
  }
}
