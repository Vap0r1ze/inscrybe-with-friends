declare namespace NodeJS {
    interface ProcessEnv {
        DISCORD_CLIENT_ID: string;
        DISCORD_CLIENT_SECRET: string;

        PUSHER_APP_ID: string;
        PUSHER_SECRET: string;
        NEXT_PUBLIC_PUSHER_KEY: string;
        NEXT_PUBLIC_PUSHER_CLUSTER: string;

        DATABASE_URL: string;
        REDIS_URL: string;
        LOCAL_DATABASE_URL?: string;

        /** Set to `local` by `pnpm dev:local`. */
        APP_MODE?: string;
        NEXT_PUBLIC_APP_MODE?: string;

        AXIOM_TOKEN?: string;
        AXIOM_DATASET?: string;
        AXIOM_DOMAIN?: string;

        CRON_SECRET: string;
        VERCEL_AUTOMATION_BYPASS_SECRET?: string;
    }
}

interface Window {
    /** Exposed for debugging in the browser console. */
    pusherClient?: import('./lib/pusher').RealtimeClient;
}

type Writeable<T> = { -readonly [P in keyof T]: T[P] };
type OmitNever<T> = Pick<T, { [K in keyof T]: T[K] extends never ? never : K }[keyof T]>;
type Extends<T, U extends T> = T extends U ? true : false;

declare module '*.lua' {
    const content: string;
    export default content;
}
