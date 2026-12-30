import { create } from 'zustand';
import { createContext, useCallback, useContext, useMemo, useRef } from 'react';
import { rulesets } from '@/lib/defs/prints';
import { hasSideDecks } from '@/lib/engine/Card';
import { FIGHT_SIDES, Fight, FightSide } from '@/lib/engine/Fight';
import { FightPacket } from '@/lib/engine/Tick';
import { Event, settleEvent } from '@/lib/engine/Events';
import { useGameStore } from './useGameStore';
import { Action, ActionRes, PlayerMessage } from '@/lib/engine/Actions';
import { clone } from '@/lib/utils';
import { ErrorType, FightError } from '@/lib/engine/Errors';
import { triggerActionSound, triggerEventSound } from './useAudio';
import { batchDuration, nextBatch } from './eventPresentation';
import { useSettingsStore } from './useSettings';
import { devtools } from 'zustand/middleware';

export const ClientContext = createContext<string | null>(null);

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

export interface FightStore {
    clients: Partial<Record<string, FightClient>>;
    newClient: (id: string, fight: Fight<'player'>, speed?: number) => void;
    deleteClient: (id: string) => void;
    setClient: (id: string, mutator: (client: FightClient) => FightClient) => void;
    /** Queues a packet's events, resting before them if a `pause` is given and the move before them just finished. */
    addPacket: (id: string, packet: FightPacket, opts?: { pause?: number, skipOnYourTurn?: boolean }) => void;
    onUIOpen: (id: string) => () => void;
    maybeConsume: (id: string, consumer?: symbol) => void;
    /** Applies every queued event at once, with no animation or sound. */
    flush: (id: string) => void;
    commitEvent: (id: string, event: Event, silent?: boolean) => void;
}

export const useClientStore = create(devtools<FightStore>((set, get) => ({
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
    maybeConsume(id, consumer = Symbol()) {
        const client = get().clients[id];
        if (!client) return;

        let queueConsumer: symbol | null = client.queueConsumer ?? consumer;
        if (queueConsumer !== consumer) return;

        const isFinished = !(client.queue.length || client.upcoming.length) || !client.uiOpen;
        if (isFinished) queueConsumer = null;

        if (queueConsumer !== client.queueConsumer) this.setClient(id, client => ({ ...client, queueConsumer }));
        if (isFinished) return;

        // Hidden tabs slow timers down to a second or more, so don't replay a backlog nobody is watching.
        if (typeof document !== 'undefined' && document.hidden) return this.flush(id);

        const [move, ...upcoming] = client.upcoming;
        if (!client.queue.length && move) {
            const yours = move.skipOnYourTurn && client.fight.turn.side === 'player';
            const rest = yours ? 0 : move.pause * 1000 / (client.speed ?? getAnimationSpeed());
            const wait = (client.restedAt ?? 0) + rest - Date.now();
            if (wait > 0) return void window.setTimeout(() => this.maybeConsume(id, consumer), wait);
            this.setClient(id, client => ({ ...client, queue: move.events, upcoming }));
            return this.maybeConsume(id, consumer);
        }

        const events = nextBatch(client.queue);
        const healthBefore = getHealthBefore(client.fight, events[0]);
        for (const event of events) this.commitEvent(id, event);

        const timeout = window.setTimeout(() => {
            if (get().clients[id]?.animating?.timeout !== timeout) return;
            this.setClient(id, client => ({ ...client, animating: null, restedAt: Date.now(), settled: [...client.settled, ...events] }));
            this.maybeConsume(id, consumer);
        }, batchDuration(events, client.speed ?? getAnimationSpeed()) * 1000);

        this.setClient(id, client => ({
            ...client,
            queue: client.queue.slice(events.length),
            animating: { event: events[0], events, timeout, healthBefore },
        }));
    },
    flush(id) {
        const client = get().clients[id];
        if (!client) return;
        if (client.animating) window.clearTimeout(client.animating.timeout);
        const playing = client.animating?.events ?? [];
        const queued = [...client.queue, ...client.upcoming.flatMap(move => move.events)];
        for (const event of queued) this.commitEvent(id, event, true);
        this.setClient(id, client => ({
            ...client,
            queue: [],
            upcoming: [],
            settled: [...client.settled, ...playing, ...queued],
            animating: null,
            queueConsumer: null,
        }));
    },
    commitEvent(id, event, silent) {
        const client = get().clients[id];
        if (!client) return;

        if (!silent) triggerEventSound(event, client.fight, client.speed ?? getAnimationSpeed());
        commitEvents(client, [clone(event)]);
        useClientStore.getState().setClient(id, client => client);
    },
}), {
    store: 'ClientStore',
}));

function getHealthBefore(fight: Fight<'player'>, event: Event) {
    if (event.type !== 'shoot' && (event.type !== 'attack' || event.direct)) return undefined;
    const [side, lane] = event.to;
    return fight.field[side][lane]?.state.health;
}

/** Whether events are still playing or waiting to, so the fight on screen is behind the real one. */
export function isCatchingUp(client: FightClient) {
    return !!(client.animating || client.queue.length || client.upcoming.length);
}

export function useClient(throwIfMissing?: false): FightClient | null;
export function useClient(throwIfMissing: true): FightClient;
export function useClient<T = FightClient>(throwIfMissing: true, selector: (client: FightClient) => T): T;
export function useClient<T = FightClient>(throwIfMissing: false, selector: (client: FightClient) => T): T | null;
export function useClient<T = FightClient>(throwIfMissing?: boolean, selector: (client: FightClient) => T = (client => client as T)): T | null {
    const id = useContext(ClientContext);
    if (throwIfMissing && !id) throw new Error('Missing client context!');
    return useClientStore(state => {
        if (!id) return null;
        const client = state.clients[id];
        if (!client && throwIfMissing) throw new Error('Missing client!');
        if (!client) return null;
        return selector(client);
    });
}

type ErrorHandlers = Partial<Record<ErrorType, (error: FightError) => Promise<void> | void>>;
export function useClientActions() {
    const id = useContext(ClientContext);
    if (!id) throw new Error('Missing client context!');
    const ratelimitRef = useRef<number[]>([]);
    const send = useCallback((
        msg: PlayerMessage,
        handlers?: ErrorHandlers,
    ) => {
        if (useClientStore.getState().clients[id]?.pending) return;
        useClientStore.getState().setClient(id, client => ({ ...client, pending: true }));

        const startTime = Date.now();
        ratelimitRef.current.push(startTime);
        if (ratelimitRef.current.length >= 10) {
            const first = ratelimitRef.current[0];
            const last = ratelimitRef.current.at(-1)!;
            // TODO: better detection, maybe force the callers to report their mouse events and detect duplicates?
            // if (last - first < 3000) throw new Error(`Caught client in an action loop! Please report this! [${type}:${data.type}]`);
            ratelimitRef.current.shift();
        }

        const promise = useGameStore.getState().sendPlayerMessage(id, msg);
        return promise.then(() => {
            console.log(
                '%s<%o> to %o took %oms',
                msg.type === 'action' ? 'Action' : 'Response',
                msg.type === 'action' ? msg.action.type : msg.res.type,
                id,
                Date.now() - startTime
            );
            if (msg.type === 'action') triggerActionSound(msg.action.type);
        }).catch(error => {
            if (error instanceof FightError) {
                const handler = handlers?.[error.type];
                if (handler) return handler(error);
            };
            throw error;
        }).catch(error => {
            if (typeof error.message !== 'string') throw error;
            useClientStore.getState().setClient(id, client => ({
                ...client,
                errors: [...client.errors, error.message],
            }));
        }).catch(error => {
            console.error(error);
        }).finally(() => {
            useClientStore.getState().setClient(id, client => ({ ...client, pending: false }));
        });
    }, [id]);
    const sendAction = useCallback(<T extends Action['type']>(type: T, data: Omit<Action<T>, 'type'>, handlers?: ErrorHandlers) => {
        const msg: PlayerMessage = { type: 'action', action: { type, ...data } as never as Action };
        return send(msg, handlers);
    }, [send]);
    const sendResponse = useCallback(<T extends ActionRes['type']>(type: T, data: Omit<ActionRes<T>, 'type'>, handlers?: ErrorHandlers) => {
        const msg: PlayerMessage = { type: 'response', res: { type, ...data } as never as ActionRes };
        return send(msg, handlers);
    }, [send]);
    return { sendAction, sendResponse };
}

/**
 * Subscribes to one part of the fight. commitEvents replaces every object an event changes,
 * so the selector may return objects from the fight, but must not build new ones.
 */
export function useFight<T>(selector: (fight: Fight<'player'>) => T): T {
    return useClient(true, client => selector(client.fight));
}

export function useHasSide(side: FightSide): boolean {
    return useFight(({ opts, players }) => hasSideDecks(rulesets[opts.ruleset]) || players[side].deckSizes.side > 0);
}

export function useFightGetter() {
    const id = useContext(ClientContext);
    if (!id) throw new Error('Missing client context!');
    return useCallback(() => {
        const client = useClientStore.getState().clients[id];
        if (!client) throw new Error('Missing client!');
        return client.fight;
    }, [id]);
}

export function useClientProp<T extends keyof FightClient>(prop: T) {
    const id = useContext(ClientContext);
    const value = useClient(true, client => client[prop]);
    const setProp = useCallback((value: FightClient[T]) => {
        if (!id) return;
        useClientStore.getState().setClient(id, client => ({
            ...client,
            [prop]: value,
        }));
    }, [id, prop]);
    return [value, setProp] as const;
}

export function useHolding() {
    const [holdingIdx, setHolding] = useClientProp('holding');
    const holdingMidplay = useClient(true, client => {
        if (client.animating?.event.type === 'play') {
            return client.animating.event.fromHand?.[1] === client.holding;
        }
    });
    const mustPlay = useFight(fight => fight.mustPlay.player);
    return [holdingMidplay ? null : (mustPlay ?? holdingIdx), setHolding] as const;
}

export function useWinner() {
    const fightLives = useFight(fight => fight.opts.lives);
    const players = useFight(fight => fight.players);
    const winner = useMemo(() => {
        for (const side of FIGHT_SIDES) {
            if (players[side].deaths >= fightLives) return FIGHT_SIDES.filter(s => s !== side)[0];
        }
        return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [players.opposing.deaths, players.player.deaths]);
    return winner;
}

function commitEvents(client: FightClient, events: Event[]) {
    const [fight, dirtyPaths] = createTrap(client.fight);
    for (const event of events) {
        settleEvent(fight, event);

        // Fix displaced indexes
        if (client.holding != null && event.type === 'play' && event.fromHand?.[0] === 'player') {
            if (client.holding === event.fromHand[1]) client.holding = null;
            else if (client.holding > event.fromHand[1]) client.holding--;
        }
    }
    for (const path of dirtyPaths) {
        let parent: any = client.fight;
        let dirtyProp: string | null = null;
        for (const prop of path.split('.')) {
            if (dirtyProp) parent = parent[dirtyProp];
            if (parent == null) {
                console.warn('Missing parent for %o in %o', dirtyProp, `fight.${path}`);
                dirtyProp = null;
                break;
            }
            dirtyProp = prop;
        }
        if (dirtyProp && parent[dirtyProp] != null && typeof parent[dirtyProp] === 'object') {
            parent[dirtyProp] = Array.isArray(parent[dirtyProp])
                ? [...parent[dirtyProp]]
                : { ...parent[dirtyProp] };
        }
    }
}

function createTrap<T extends object>(root: T) {
    const dirtyPaths = new Set<string>();
    const cache = new Map<string, any>();
    const reverseProxy = new Map<object, object>();
    const makeTrap = <O extends object>(obj: O, path: string[]): O => {
        const trap = new Proxy(obj, {
            set(target, prop, value) {
                const originalObj = reverseProxy.get(value);
                if (originalObj) value = originalObj;
                for (let i = 0; i <= path.length; i++)
                    dirtyPaths.add(path.slice(0, i).join('.'));
                return Reflect.set(target, prop, value);
            },
            deleteProperty(target, prop) {
                for (let i = 0; i <= path.length; i++)
                    dirtyPaths.add(path.slice(0, i).join('.'));
                return Reflect.deleteProperty(target, prop);
            },
            get(target, prop) {
                const value = Reflect.get(target, prop);
                if (typeof value !== 'object' || value == null || typeof prop === 'symbol') return value;
                // Settlers replace cards instead of changing them, so there's nothing to watch inside one
                if (path.length === 2 && ['field', 'hands', 'haunted'].includes(path[0])) return value;
                const newPath = [...path, prop];
                const trap = cache.get(newPath.join('.')) ?? makeTrap(value, newPath);
                return trap;
            },
        });
        cache.set(path.join('.'), trap);
        reverseProxy.set(trap, obj);
        return trap;
    };
    return [makeTrap(root, []), dirtyPaths] as const;
}

/** How fast events play: the player's setting, never 0. */
export function getAnimationSpeed() {
    const speed = useSettingsStore.getState().animationSpeed;
    return Number.isFinite(speed) && speed > 0 ? speed : 1;
}

export { animationDurations } from './eventPresentation';
