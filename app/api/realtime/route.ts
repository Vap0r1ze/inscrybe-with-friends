import { isLocalDevelopment } from '@/lib/environment';
import { auth } from '@/server/auth';
import { subscribeLocalRealtime } from '@/server/local-realtime';
import { NextRequest } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
    if (!isLocalDevelopment || process.env.NODE_ENV === 'production') {
        return new Response('Not found', { status: 404 });
    }

    const session = await auth();
    const channel = request.nextUrl.searchParams.get('channel');
    const userId = request.nextUrl.searchParams.get('user');
    // Anyone can watch a game's channel, but your own events need you signed in
    if (!channel && !session?.user?.id) return new Response('Unauthorized', { status: 401 });
    if (userId && userId !== 'self' && userId !== session?.user?.id) return new Response('Forbidden', { status: 403 });
    if (!channel && !userId) return new Response('Missing target', { status: 400 });

    const target = channel ? `channel:${channel}` : `user:${session?.user?.id}`;
    const encoder = new TextEncoder();
    let unsubscribe = () => undefined as void;
    let keepAlive: ReturnType<typeof setInterval>;

    const stream = new ReadableStream({
        start(controller) {
            const send = (event: string, data: unknown) => {
                controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
            };
            unsubscribe = subscribeLocalRealtime(target, send);
            controller.enqueue(encoder.encode(': connected\n\n'));
            keepAlive = setInterval(() => controller.enqueue(encoder.encode(': keepalive\n\n')), 15_000);
        },
        cancel() {
            unsubscribe();
            clearInterval(keepAlive);
        },
    });

    request.signal.addEventListener('abort', () => {
        unsubscribe();
        clearInterval(keepAlive);
    }, { once: true });

    return new Response(stream, {
        headers: {
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
            'Content-Type': 'text/event-stream',
        },
    });
}
