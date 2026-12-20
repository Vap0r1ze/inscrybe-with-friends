import PusherClient from 'pusher-js';
import { trpcProxy } from './trpc';
import type { GameEndMessage, UserGamePacket } from '@/server/pusher';
import { FightPacket } from './engine/Tick';
import { isLocalDevelopment } from './environment';

type EventListener = (data: any) => void;
type RealtimeChannel = {
    bind(event: string, listener: EventListener): void;
};
export type RealtimeClient = {
    subscribe(channel: string): RealtimeChannel;
    unsubscribe(channel: string): void;
    signin(): void;
    user: {
        bind(event: string, listener: EventListener): void;
        unbind(event: string, listener: EventListener): void;
    };
};

class LocalEventTarget {
    private source?: EventSource;
    private readonly listeners = new Map<string, Set<EventListener>>();
    private readonly boundEvents = new Set<string>();

    connect(url: string) {
        if (this.source || typeof EventSource === 'undefined') return;
        this.source = new EventSource(url);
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

const productionClient = isLocalDevelopment ? null : new PusherClient(process.env.NEXT_PUBLIC_PUSHER_KEY, {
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

export const pusherClient: RealtimeClient = isLocalDevelopment
    ? new LocalRealtimeClient()
    : productionClient as unknown as RealtimeClient;

export function subscribeGamePacket(gameId: string, onPacket: (packet: FightPacket) => void) {
    const listener = (data: UserGamePacket) => {
        if (data.gameId === gameId) onPacket(data.packet);
    };
    pusherClient.user.bind('game-packet', listener);
    return () => void pusherClient.user.unbind('game-packet', listener);
}

export function subscribeGameEnd(gameId: string, onEnd: (message: string) => void) {
    const listener = (data: GameEndMessage) => {
        if (data.gameId === gameId) onEnd(data.message);
    };
    pusherClient.user.bind('game-end', listener);
    return () => void pusherClient.user.unbind('game-end', listener);
}
