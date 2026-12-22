import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { connectDB, isMongoConfigured } from '@/lib/db';
import { getSystemVersion } from '@/lib/system-state';

export const dynamic = 'force-dynamic';

export async function GET() {
  const configured = isMongoConfigured();
  if (!configured) {
    return NextResponse.json(
      {
        ok: false,
        status: 'unconfigured',
        database: 'missing MONGODB_URI',
        timestamp: new Date().toISOString(),
      },
      { status: 503 }
    );
  }

  try {
    await connectDB();
    const state = await getSystemVersion();
    return NextResponse.json({
      ok: true,
      status: 'healthy',
      database: mongoose.connection.readyState === 1 ? 'connected' : 'connecting',
      systemVersion: state.version,
      lastEventType: state.lastEventType,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        status: 'error',
        database: 'disconnected',
        message: err instanceof Error ? err.message : 'Database connection failed',
        timestamp: new Date().toISOString(),
      },
      { status: 500 }
    );
  }
}
