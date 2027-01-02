// Server-only: validates the environment at startup (see instrumentation.ts).
// Never import this from client code.
import { z } from 'zod';
import { isLocalDevelopment } from './environment';

// An empty value still defines the variable, so treat it as missing.
const str = z.preprocess(value => value === '' ? undefined : value, z.string().optional());
const url = z.preprocess(value => value === '' ? undefined : value, z.string().url().optional());

const schema = z.object({
    AUTH_SECRET: str,
    NEXTAUTH_SECRET: str,
    DATABASE_URL: str,
    REDIS_URL: url,
    DISCORD_CLIENT_ID: str,
    DISCORD_CLIENT_SECRET: str,
    GOOGLE_CLIENT_ID: str,
    GOOGLE_CLIENT_SECRET: str,
    PUSHER_APP_ID: str,
    PUSHER_SECRET: str,
    NEXT_PUBLIC_PUSHER_KEY: str,
    NEXT_PUBLIC_PUSHER_CLUSTER: str,
    CRON_SECRET: str,
    VAPID_PUBLIC_KEY: str,
    VAPID_PRIVATE_KEY: str,
    AXIOM_TOKEN: str,
    AXIOM_DATASET: str,
    AXIOM_DOMAIN: str,
    VERCEL_AUTOMATION_BYPASS_SECRET: str,
    LOCAL_DATABASE_URL: str,
});

type Env = z.infer<typeof schema>;

// Local mode keeps everything in SQLite and memory and signs in without Discord.
const requiredHosted = [
    'DATABASE_URL',
    'REDIS_URL',
    'DISCORD_CLIENT_ID',
    'DISCORD_CLIENT_SECRET',
    'PUSHER_APP_ID',
    'PUSHER_SECRET',
    'NEXT_PUBLIC_PUSHER_KEY',
    'NEXT_PUBLIC_PUSHER_CLUSTER',
    'CRON_SECRET',
] as const satisfies (keyof Env)[];

const requiredLocal = ['DATABASE_URL'] as const satisfies (keyof Env)[];

function parseEnv(): Env {
    const result = schema.safeParse(process.env);
    const problems = result.success
        ? []
        : result.error.issues.map(issue => `${issue.path.join('.')} (invalid)`);
    const isSet = (name: keyof Env) => !!process.env[name];

    if (!isSet('AUTH_SECRET') && !isSet('NEXTAUTH_SECRET')) {
        problems.push('AUTH_SECRET or NEXTAUTH_SECRET (missing)');
    }
    for (const name of isLocalDevelopment ? requiredLocal : requiredHosted) {
        if (!isSet(name)) problems.push(`${name} (missing)`);
    }

    if (problems.length) {
        const mode = isLocalDevelopment ? 'local' : 'hosted';
        throw new Error(`Invalid environment for ${mode} mode:\n  - ${problems.join('\n  - ')}`);
    }
    return result.data!;
}

export const env = parseEnv();
