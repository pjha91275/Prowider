import { NextRequest } from 'next/server';
import { ensureSeeded } from '@/lib/seed-data';
import { getSystemVersion } from '@/lib/system-state';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Server-Sent Events (SSE) stream that watches SystemState.version in MongoDB.
 * Works cleanly across stateless Vercel serverless instances AND local dev without
 * requiring Socket.io sticky sessions or an external Redis pub/sub broker.
 */
export async function GET(req: NextRequest) {
  await ensureSeeded();

  const encoder = new TextEncoder();
  let closed = false;
  let intervalId: ReturnType<typeof setInterval> | null = null;
  let maxLifeTimeoutId: ReturnType<typeof setTimeout> | null = null;

  const stream = new ReadableStream({
    async start(controller) {
      let lastVersion = -1;

      const sendEvent = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
          );
        } catch {
          closed = true;
        }
      };

      try {
        const initial = await getSystemVersion();
        lastVersion = initial.version;
        sendEvent('connected', initial);
      } catch {
        sendEvent('error', { message: 'Unable to read initial database version.' });
      }

      const pollIntervalMs = 1500;
      let ticks = 0;

      intervalId = setInterval(async () => {
        if (closed) return;
        ticks += 1;
        try {
          const current = await getSystemVersion();
          if (current.version !== lastVersion) {
            lastVersion = current.version;
            sendEvent('update', current);
          } else if (ticks % 10 === 0) {
            // Keep-alive heartbeat every ~15s
            controller.enqueue(encoder.encode(': heartbeat\n\n'));
          }
        } catch {
          // Transient DB hiccup; keep stream open for next tick
        }
      }, pollIntervalMs);

      // Cleanly recycle connection after 25s so Vercel serverless limits never cause 504s;
      // browser EventSource reconnects automatically.
      maxLifeTimeoutId = setTimeout(() => {
        closed = true;
        if (intervalId) clearInterval(intervalId);
        try {
          controller.close();
        } catch {
          // Already closed
        }
      }, 25_000);

      req.signal.addEventListener('abort', () => {
        closed = true;
        if (intervalId) clearInterval(intervalId);
        if (maxLifeTimeoutId) clearTimeout(maxLifeTimeoutId);
        try {
          controller.close();
        } catch {
          // Already closed
        }
      });
    },
    cancel() {
      closed = true;
      if (intervalId) clearInterval(intervalId);
      if (maxLifeTimeoutId) clearTimeout(maxLifeTimeoutId);
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
