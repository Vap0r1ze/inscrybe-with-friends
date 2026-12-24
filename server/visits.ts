export type Visit = { page: string, referrer?: string, ref?: string };

// Things that load pages but aren't people, link previews in chat apps included
const BOTS = /bot\b|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|headless|lighthouse|curl|wget|python|node|axios/i;

// Signing in leaves for Discord and comes back, so this isn't a new visit. Links in Discord itself send no referrer
const SIGN_IN_HOST = 'discord.com';

const REF_LENGTH = 40;

function getHost(url: string | null) {
    try {
        return url ? new URL(url).hostname.replace(/^www\./, '') : undefined;
    } catch {
        return undefined;
    }
}

/**
 * Who sent someone to the site, or null if this request isn't a person arriving: a prefetch, a move between pages,
 * a bot or a return from sign-in. Holds nothing about the person, and only the other site's name, not its full address.
 */
export function getVisit(url: URL, headers: Headers): Visit | null {
    if (headers.has('x-nextjs-data') || /prefetch/i.test(headers.get('sec-purpose') ?? headers.get('purpose') ?? '')) return null;
    const agent = headers.get('user-agent');
    if (!agent || BOTS.test(agent)) return null;

    const referrer = getHost(headers.get('referer'));
    if (referrer === getHost(`https://${headers.get('host')}`) || referrer === SIGN_IN_HOST) return null;

    return {
        // Without the game id or challenge code
        page: url.pathname.split('/').slice(0, 3).join('/'),
        referrer,
        ref: url.searchParams.get('ref')?.slice(0, REF_LENGTH) || undefined,
    };
}
