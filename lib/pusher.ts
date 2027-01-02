import PusherClient from 'pusher-js';
import { trpcProxy } from './trpc';
import type { ChallengeAcceptedMessage, GameEndMessage, NumberedPacket, PlayerGamePacket, RematchMessage, UserGamePacket } from '@/server/pusher';
import { isLocalDevelopment } from './environment';
import { TAB_CHANNEL_PREFIX, viewingPrefix } from './realtimeChannels';

type EventListener = (data: any) => void;
type RealtimeChannel = {
    bind(event: string, listener: EventListener): void;
};
export type RealtimeClient = {
    subscribe(channel: string): RealtimeChannel;
    unsubscribe(channel: string): void;
    signin(): void;
    connection: {
        bind(event: 'connected', listener: () => void): void;
        unbind(event: 'connected', listener: () => void): void;
    };
    user: {
        bind(event: string, listener: EventListener): void;
        unbind(event: string, listener: EventListener): void;
        /** Resolves once the user's own events come in, or signing in failed. Null before `signin`. */
        signinDonePromise: Promise<void> | null;
    };
};

/** Sent by Pusher on a channel each time it starts receiving, so again after a reconnect. */
const SUBSCRIBED = 'pusher:subscription_succeeded';

class LocalEventTarget {
    private source?: EventSource;
    private readonly listeners = new Map<string, Set<EventListener>>();
    private readonly boundEvents = new Set<string>();
    signinDonePromise: Promise<void> | null = null;

    connect(url: string) {
        if (this.source || typeof EventSource === 'undefined') return;
        const source = this.source = new EventSource(url);
        source.addEventListener('open', () => {
            for (const event of ['connected', SUBSCRIBED]) for (const listener of this.listeners.get(event) ?? []) listener(null);
        });
        this.signinDonePromise = new Promise(resolve => source.addEventListener('open', () => resolve(), { once: true }));
        for (const event of this.listeners.keys()) this.bindSource(event);
    }

    close() {
        this.source?.close();
        this.source = undefined;
        this.boundEvents.clear();
    }

    bind(event: string, listener: EventListener) {
        const eventListeners = this.listeners.get(event) ?? new Set<EventListener>();
        eventListeners.add(listener);
        this.listeners.set(event, eventListeners);
        this.bindSource(event);
    }

    unbind(event: string, listener: EventListener) {
        this.listeners.get(event)?.delete(listener);
    }

    private bindSource(event: string) {
        if (!this.source || this.boundEvents.has(event)) return;
        this.boundEvents.add(event);
        this.source.addEventListener(event, message => {
            const eventData = JSON.parse((message as MessageEvent<string>).data);
            for (const listener of this.listeners.get(event) ?? []) listener(eventData);
        });
    }
}

class LocalRealtimeClient implements RealtimeClient {
    private readonly channels = new Map<string, LocalEventTarget>();
    readonly user = new LocalEventTarget();
    readonly connection = this.user;

    signin() {
        this.user.connect('/api/realtime?user=self');
    }

    subscribe(channel: string) {
        const target = new LocalEventTarget();
        target.connect(`/api/realtime?channel=${encodeURIComponent(channel)}`);
        this.channels.set(channel, target);
        return target;
    }

    unsubscribe(channel: string) {
        this.channels.get(channel)?.close();
        this.channels.delete(channel);
    }
}

const connect = () => new PusherClient(process.env.NEXT_PUBLIC_PUSHER_KEY, {
    cluster: process.env.NEXT_PUBLIC_PUSHER_CLUSTER,
    channelAuthorization: {
        endpoint: '',
        transport: 'ajax',
        customHandler: async (channelInfo, callback) => {
            trpcProxy.pusher.authorize.query(channelInfo)
                .then(auth => callback(null, auth))
                .catch(err => callback(err, null));
        },
    },
    userAuthentication: {
        endpoint: '',
        transport: 'ajax',
        customHandler: async ({ socketId }, callback) => {
            trpcProxy.pusher.authenticate.query({ socketId })
                .then(auth => callback(null, auth))
                .catch(err => callback(err, null));
        },
    },
});

const reconnectListeners = new Set<() => void>();
let client: RealtimeClient | null = null;
/**
 * Connects the first time it's needed. Pusher only allows so many connections at once, so pages without live
 * updates (the home page, replays watched signed out, and anything drawn on the server) don't use one up.
 */
function getClient() {
    if (!client) {
        client = isLocalDevelopment ? new LocalRealtimeClient() : connect() as unknown as RealtimeClient;
        if (!isLocalDevelopment) client.subscribe(`${TAB_CHANNEL_PREFIX}${crypto.randomUUID()}`);
        let connectedBefore = false;
        client.connection.bind('connected', () => {
            if (connectedBefore) for (const listener of reconnectListeners) listener();
            connectedBefore = true;
        });
        window.pusherClient = client;
    }
    return client;
}

/** Starts receiving the signed-in user's own events. */
export const signInToPusher = () => getClient().signin();

/** Waits until packets sent to this user reach the page. */
export const waitForUserEvents = async () => void await getClient().user.signinDonePromise;

/** `onConnect` runs whenever packets start coming in, since any sent before that are lost. */
export function subscribeGamePacket(gameId: string, onPacket: (packet: NumberedPacket) => void, onConnect: () => void) {
    const { user, connection } = getClient();
    const listener = (data: UserGamePacket) => {
        if (data.gameId === gameId) onPacket(data);
    };
    const onConnected = () => void waitForUserEvents().then(onConnect);
    user.bind('game-packet', listener);
    connection.bind('connected', onConnected);
    return () => {
        user.unbind('game-packet', listener);
        connection.unbind('connected', onConnected);
    };
}

export function subscribeGameEnd(gameId: string, onEnd: (end: GameEndMessage) => void) {
    const listener = (data: GameEndMessage) => {
        if (data.gameId === gameId) onEnd(data);
    };
    getClient().user.bind('game-end', listener);
    return () => void getClient().user.unbind('game-end', listener);
}

export function subscribeChallengeAccepted(onAccepted: (message: ChallengeAcceptedMessage) => void) {
    getClient().user.bind('challenge-accepted', onAccepted);
    return () => void getClient().user.unbind('challenge-accepted', onAccepted);
}

export function showViewing(userId: string, page: string) {
    const channel = `${viewingPrefix(userId)}${page}`;
    getClient().subscribe(channel);
    return () => getClient().unsubscribe(channel);
}

export function subscribeOwnGames(handlers: {
    onMove: (move: PlayerGamePacket) => void,
    onEnd: () => void,
    onAccepted: () => void,
    onReconnect: () => void,
}) {
    const { user } = getClient();
    user.bind('game-packet', handlers.onMove);
    user.bind('game-end', handlers.onEnd);
    user.bind('challenge-accepted', handlers.onAccepted);
    reconnectListeners.add(handlers.onReconnect);
    return () => {
        user.unbind('game-packet', handlers.onMove);
        user.unbind('game-end', handlers.onEnd);
        user.unbind('challenge-accepted', handlers.onAccepted);
        reconnectListeners.delete(handlers.onReconnect);
    };
}

/** Rematches offered, cancelled or started in any of this user's games. */
export function subscribeRematches(onRematch: (message: RematchMessage) => void) {
    getClient().user.bind('rematch', onRematch);
    return () => void getClient().user.unbind('rematch', onRematch);
}

export function subscribeRematch(gameId: string, onRematch: (message: RematchMessage) => void) {
    return subscribeRematches(data => {
        if (data.gameId === gameId) onRematch(data);
    });
}

// Watchers get the game's packets, end and rematch from the game's own channel
export function subscribeSpectating(gameId: string, handlers: {
    onPacket: (packet: NumberedPacket) => void,
    /** Runs whenever packets start coming in, since any sent before that are lost. */
    onConnect?: () => void,
    onEnd: (end: GameEndMessage) => void,
    onRematch: (message: RematchMessage) => void,
}) {
    const channelName = `private-game@${gameId}`;
    const channel = getClient().subscribe(channelName);
    channel.bind('game-packet', (data: UserGamePacket) => handlers.onPacket(data));
    channel.bind(SUBSCRIBED, () => handlers.onConnect?.());
    channel.bind('game-end', (data: GameEndMessage) => handlers.onEnd(data));
    channel.bind('rematch', (data: RematchMessage) => handlers.onRematch(data));
    return () => getClient().unsubscribe(channelName);
}
