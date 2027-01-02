import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import type { ActionReq, Asker } from '@/lib/engine/Actions';
import { Fight } from '@/lib/engine/Fight';
import { FightPacket } from '@/lib/engine/Tick';
import { Event } from '@/lib/engine/Events';
import { Playback, createPlayback } from './clientPlayback';

export interface FightClient {
    id: string;
    nonce: string;
    fight: Fight<'player'>;
    pending: boolean;
    settled: Event[];
    queue: Event[];
    /** Moves waiting for `queue` to run out, each with the pause to leave before it. */
    upcoming: UpcomingMove[];
    /** When the last event finished playing. */
    restedAt?: number;
    holding?: number | null;
    /** The step playing now: `event` is its first event, `events` all of them (quiet events play together). */
    animating?: { event: Event, events: Event[], timeout: number, healthBefore?: number } | null;
    hammering?: boolean;
    relocating?: { req: ActionReq<'relocate'>, card: number } | null;
    errors: string[];
    opponent?: {
        discord?: boolean;
        name: string;
        image?: string;
    };
    uiOpen?: number;
    /** How fast this client's events play, instead of the player's animation speed. */
    speed?: number;
    queueConsumer?: symbol | null;
    /** The number of the last packet queued, in online games. */
    received?: number;
    /** How the game ended, if its page missed the message. */
    endMessage?: string;
}

interface UpcomingMove {
    events: Event[];
    /** Seconds to rest after the move before it, at 1x speed. */
    pause: number;
    /** Leave out the pause on your own turn, so your clicks play right away. */
    skipOnYourTurn: boolean;
}

export interface FightStore extends Playback {
    clients: Partial<Record<string, FightClient>>;
    newClient: (id: string, fight: Fight<'player'>, speed?: number) => void;
    deleteClient: (id: string) => void;
    setClient: (id: string, mutator: (client: FightClient) => FightClient) => void;
    /** Queues a packet's events, resting before them if a `pause` is given and the move before them just finished. */
    addPacket: (id: string, packet: FightPacket, opts?: { pause?: number, skipOnYourTurn?: boolean }) => void;
    onUIOpen: (id: string) => () => void;
}

export const useClientStore = create(devtools<FightStore>((set, get) => ({
    ...createPlayback(get),
    clients: {},
    newClient(id, fight, speed) {
        set(state => ({
            clients: {
                ...state.clients,
                [id]: {
                    id,
                    nonce: crypto.randomUUID(),
                    fight,
                    speed,
                    pending: false,
                    settled: [],
                    queue: [],
                    upcoming: [],
                    errors: [],
                    uiOpen: 0,
                },
            },
        }));
    },
    deleteClient(id: string) {
        set(state => {
            const clients = { ...state.clients };
            delete clients[id];
            return { clients };
        });
    },
    setClient(id, mutator) {
        set(state => {
            const client = state.clients[id];
            if (!client) return state;
            return {
                clients: {
                    ...state.clients,
                    [id]: mutator(client),
                },
            };
        });
    },
    addPacket(id, packet, { pause = 0, skipOnYourTurn = false } = {}) {
        this.setClient(id, client => pause || client.upcoming.length
            ? { ...client, upcoming: [...client.upcoming, { events: packet.settled, pause, skipOnYourTurn }] }
            : { ...client, queue: [...client.queue, ...packet.settled] });
        setTimeout(() => this.maybeConsume(id), 0);
    },
    onUIOpen(id) {
        this.setClient(id, client => ({ ...client, uiOpen: (client.uiOpen ?? 0) + 1 }));
        setTimeout(() => this.maybeConsume(id), 0);
        return () => {
            this.setClient(id, client => ({ ...client, uiOpen: Math.max(0, (client.uiOpen ?? 0) - 1) }));
        };
    },
}), {
    store: 'ClientStore',
}));

export function getNextAsker({ queue, upcoming }: Pick<FightClient, 'queue' | 'upcoming'>): Asker | null {
    for (const events of [queue, ...upcoming.map(move => move.events)]) {
        const next = events.find((event): event is Event<'request'> => event.type === 'request' && event.side === 'player');
        if (next) return next.req.type === 'chooseDraw' ? null : next.by ?? null;
    }
    return null;
}

/** Whether events are still playing or waiting to, so the fight on screen is behind the real one. */
export function isCatchingUp(client: FightClient) {
    return !!(client.animating || client.queue.length || client.upcoming.length);
}
