import { waitUntil } from '@vercel/functions';

export type LogContext = Partial<{
    gameId: string;
    challenge: string;
    userId: string;
}>;
export type LogEvent = {
    _time: string;
    env: string;
    message: string;
    level?: 'info' | 'warn' | 'error' | 'debug' | 'verbose';
} & LogContext;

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
    log: (message: string, { ctx, level }: { ctx?: LogContext, level?: LogEvent['level'] }) => {
        if (level === 'error') console.error(message, ctx ?? '');
        else if (level === 'warn') console.warn(message, ctx ?? '');
        if (!ingestUrl) return;
        logger.events.push({ _time: new Date().toISOString(), env, message, level, ...ctx });
    },
    info: (message: string, ctx?: LogContext) => logger.log(message, { ctx, level: 'info' }),
    warn: (message: string, ctx?: LogContext) => logger.log(message, { ctx, level: 'warn' }),
    error: (message: string, ctx?: LogContext) => logger.log(message, { ctx, level: 'error' }),
    debug: (message: string, ctx?: LogContext) => logger.log(message, { ctx, level: 'debug' }),
    verbose: (message: string, ctx?: LogContext) => logger.log(message, { ctx, level: 'verbose' }),

    /**
     * Sends buffered events to Axiom after the response goes out, so requests
     * never wait on it. Does nothing when Axiom isn't configured.
     */
    flush: () => {
        if (!ingestUrl || !logger.events.length) return;
        waitUntil(send(logger.events.splice(0)));
    },
};
