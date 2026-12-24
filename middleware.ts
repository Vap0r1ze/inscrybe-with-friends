import { NextFetchEvent, NextRequest, NextResponse } from 'next/server';
import { logger } from '@/server/logger';
import { getVisit } from '@/server/visits';

// The pages people get links to. Next asks the server before moving to any page listed here, so leave the rest out
export const config = {
    matcher: ['/', '/play', '/play/vs/:code', '/play/game/:gameId', '/play/replay/:gameId'],
};

// Most pages are static, so this is the only code of ours that runs when someone opens one
export function middleware(req: NextRequest, event: NextFetchEvent) {
    const visit = req.method === 'GET' ? getVisit(req.nextUrl, req.headers) : null;
    if (visit) {
        logger.event('page.visited', `Visited ${visit.page}`, visit);
        logger.flush(sending => event.waitUntil(sending));
    }
    return NextResponse.next();
}
