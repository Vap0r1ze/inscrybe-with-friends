import { waitUntil } from '@vercel/functions';
import type { DeckType } from '@/lib/engine/Deck';

export type LogContext = Partial<{
    gameId: string;
    challenge: string;
    userId: string;
}>;
type Level = 'info' | 'warn' | 'error' | 'debug' | 'verbose';
export type LogEvent = {
    _time: string;
    env: string;
    /** Where the log came from. Everything here runs on the server. */
    source: 'backend';
    message: string;
    level?: Level;
    /** What happened, for charts. Only on logs sent with `logger.event`. */
    event?: EventType;
} & LogContext;

export type Seat = 'player' | 'bot';
/** `broken`: the game stopped without a winner. */
export type GameEnding = 'played' | 'forfeit' | 'claimed' | 'broken';
type BotFields = { botId?: string, botLevel?: string };

/**
 * The events that charts count, and the fields each one carries. Charts filter on these names, not on the message,
 * so messages can be reworded freely but renaming an event or a field breaks its charts.
 */
type EventFields = {
    /** Someone arrived from outside the site. `ref` is the link's own `?ref=` tag. */
    'page.visited': { page: string, referrer?: string, ref?: string };
    'user.created': { userId: string };
    'user.signedIn': { userId: string };
    'challenge.created': { userId: string, challenge: string };
    'challenge.accepted': { userId: string, challenge: string, gameId: string };
    /** `rematch`: it was a rematch offer, not a new challenge. */
    'challenge.cancelled': { userId: string, challenge: string, rematch: boolean, ageMinutes: number };
    /** `gameId` is the finished game. A bot accepts right away, so its rematches only log `game.started`. */
    'rematch.offered': { userId: string, challenge: string, gameId: string };
    'deck.saved': { userId: string, deckId: string, ruleset: string, cardCount: number, isNew: boolean };
    'deck.shared': { userId: string, shareCode: string };
    'deck.imported': { userId: string, shareCode: string, deckId: string };
    'game.started': {
        gameId: string,
        ruleset: string,
        /** The settings that weren't on their default, in words. */
        settings: string[],
        against: Seat,
        userId?: string,
        challenge?: string,
        firstId: string,
        firstName?: string,
        firstDeckId: string,
        firstCards: string[],
        firstSideCards: string[],
        secondId: string,
        secondName?: string,
        secondDeckId: string,
        secondCards: string[],
        secondSideCards: string[],
    } & BotFields;
    /** Someone who isn't playing opened a live game. No `userId` if they're signed out. */
    'game.watched': { gameId: string, userId?: string };
    'game.move': { gameId: string, userId: string, by: Seat };
    'move.rejected': { gameId: string, userId: string, by: Seat, reason: string };
    /** Only cards from a deck, not ones that effects create. `opening`: part of the starting hand. */
    'card.drawn': { gameId: string, userId: string, by: Seat, card: string, pile: DeckType, opening: boolean };
    'card.played': { gameId: string, userId: string, by: Seat, card: string };
    /** `count`: how many this player has been dealt in the game, with this one. */
    'starvation.dealt': { gameId: string, userId: string, by: Seat, count: number };
    'bot.turn': { gameId: string, botLevel: string, moves: number, thinkMs: number };
    'bot.failed': { gameId: string, botLevel?: string, reason: string };
    'game.ended': {
        gameId: string,
        ending: GameEnding,
        against: Seat,
        winnerId?: string,
        wonBy?: Seat,
        moves: number,
        turns: number,
        minutes: number,
        firstId?: string,
        firstWon?: boolean,
        firstLives?: number,
        secondLives?: number,
    } & BotFields;
    'pusher.sent': { name: string, recipientId?: string };
    'pusher.connections': { connections: number };
    'request.slow': { endpoint: string, ms: number, userId?: string };
};
type EventType = keyof EventFields;

const { AXIOM_TOKEN, AXIOM_DATASET, AXIOM_DOMAIN } = process.env;
const ingestUrl = AXIOM_TOKEN && AXIOM_DATASET
    ? `https://${AXIOM_DOMAIN || 'us-east-1.aws.edge.axiom.co'}/v1/ingest/${encodeURIComponent(AXIOM_DATASET)}`
    : null;
const env = process.env.VERCEL_ENV ?? 'local';

async function send(events: LogEvent[]) {
    try {
        const res = await fetch(ingestUrl!, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${AXIOM_TOKEN}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(events),
        });
        if (!res.ok) console.error(`[logger] Axiom ingest failed: ${res.status} ${await res.text()}`);
    } catch (err) {
        console.error('[logger] Axiom ingest failed', err);
    }
}

export const logger = {
    events: [] as LogEvent[],
    log: (message: string, { ctx, level }: { ctx?: LogContext & { event?: EventType }, level?: Level }) => {
        if (level === 'error') console.error(message, ctx ?? '');
        else if (level === 'warn') console.warn(message, ctx ?? '');
        if (!ingestUrl) return;
        logger.events.push({ _time: new Date().toISOString(), env, source: 'backend', message, level, ...ctx });
    },
    info: (message: string, ctx?: LogContext) => logger.log(message, { ctx, level: 'info' }),
    warn: (message: string, ctx?: LogContext) => logger.log(message, { ctx, level: 'warn' }),
    error: (message: string, ctx?: LogContext) => logger.log(message, { ctx, level: 'error' }),
    debug: (message: string, ctx?: LogContext) => logger.log(message, { ctx, level: 'debug' }),
    verbose: (message: string, ctx?: LogContext) => logger.log(message, { ctx, level: 'verbose' }),
    /** Logs something charts count, with its own fields. */
    event: <T extends EventType>(event: T, message: string, fields: EventFields[T], level: Level = 'info') =>
        logger.log(message, { ctx: { ...fields, event }, level }),

    /**
     * Sends buffered events to Axiom after the response goes out, so requests
     * never wait on it. Does nothing when Axiom isn't configured.
     */
    flush: () => {
        if (!ingestUrl || !logger.events.length) return;
        waitUntil(send(logger.events.splice(0)));
    },
};
