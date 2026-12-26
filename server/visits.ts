import type { IncomingMessage } from 'http';
import { logger } from './logger';

type Visit = { page: string, referrer?: string, ref?: string };

// Things that load pages but aren't people, link previews in chat apps included
const BOTS = /bot\b|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|headless|lighthouse|curl|wget|python|node|axios/i;

// Signing in leaves for these and comes back, so this isn't a new visit. Links in Discord itself send no referrer
const SIGN_IN_HOSTS = ['discord.com', 'accounts.google.com'];

const REF_LENGTH = 40;

function getHost(url: string | undefined) {
    try {
        return url ? new URL(url).hostname.replace(/^www\./, '') : undefined;
    } catch {
        return undefined;
    }
}

/**
 * Who sent someone to the site, or null if this request isn't a person arriving: a prefetch, a page opened from
 * another page, a bot or a return from sign-in. Holds nothing about the person, and only the other site's name.
 */
export function getVisit({ url = '/', headers }: Pick<IncomingMessage, 'url' | 'headers'>): Visit | null {
    if (/prefetch/i.test(String(headers['sec-purpose'] ?? headers.purpose))) return null;
    const agent = headers['user-agent'];
    if (!agent || BOTS.test(agent)) return null;

    const referrer = getHost(headers.referer);
    if (referrer && [...SIGN_IN_HOSTS, getHost(`https://${headers.host}`)].includes(referrer)) return null;

    const { pathname, searchParams } = new URL(url, 'https://site');
    return {
        // Without the game id or challenge code
        page: pathname.split('/').slice(0, 3).join('/'),
        referrer,
        ref: searchParams.get('ref')?.slice(0, REF_LENGTH) || undefined,
    };
}

export function logVisit(req: IncomingMessage) {
    const visit = getVisit(req);
    if (!visit) return;
    logger.event('page.visited', `Visited ${visit.page}`, visit);
    logger.flush();
}
