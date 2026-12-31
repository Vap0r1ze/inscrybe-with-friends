import { clone } from '@/lib/utils';
import { Event } from '@/lib/engine/Events';
import { Fight } from '@/lib/engine/Fight';
import { triggerEventSound } from './useAudio';
import { batchDuration, nextBatch } from './eventPresentation';
import { getAnimationSpeed } from './useSettings';
import { commitEvents } from './commitEvents';
import type { FightStore } from './useClientStore';

export interface Playback {
    maybeConsume: (id: string, consumer?: symbol) => void;
    /** Applies every queued event at once, with no animation or sound. */
    flush: (id: string) => void;
    commitEvent: (id: string, event: Event, silent?: boolean) => void;
}

function getHealthBefore(fight: Fight<'player'>, event: Event) {
    if (event.type !== 'shoot' && (event.type !== 'attack' || event.direct)) return undefined;
    const [side, lane] = event.to;
    return fight.field[side][lane]?.state.health;
}

export const createPlayback = (get: () => FightStore): Playback => ({
    maybeConsume(id, consumer = Symbol()) {
        const client = get().clients[id];
        if (!client) return;

        let queueConsumer: symbol | null = client.queueConsumer ?? consumer;
        if (queueConsumer !== consumer) return;

        const isFinished = !(client.queue.length || client.upcoming.length) || !client.uiOpen;
        if (isFinished) queueConsumer = null;

        if (queueConsumer !== client.queueConsumer) get().setClient(id, client => ({ ...client, queueConsumer }));
        if (isFinished) return;

        // Hidden tabs slow timers down to a second or more, so don't replay a backlog nobody is watching.
        if (typeof document !== 'undefined' && document.hidden) return get().flush(id);

        const [move, ...upcoming] = client.upcoming;
        if (!client.queue.length && move) {
            const yours = move.skipOnYourTurn && client.fight.turn.side === 'player';
            const rest = yours ? 0 : move.pause * 1000 / (client.speed ?? getAnimationSpeed());
            const wait = (client.restedAt ?? 0) + rest - Date.now();
            if (wait > 0) return void window.setTimeout(() => get().maybeConsume(id, consumer), wait);
            get().setClient(id, client => ({ ...client, queue: move.events, upcoming }));
            return get().maybeConsume(id, consumer);
        }

        const events = nextBatch(client.queue);
        const healthBefore = getHealthBefore(client.fight, events[0]);
        for (const event of events) get().commitEvent(id, event);

        const timeout = window.setTimeout(() => {
            if (get().clients[id]?.animating?.timeout !== timeout) return;
            get().setClient(id, client => ({ ...client, animating: null, restedAt: Date.now(), settled: [...client.settled, ...events] }));
            get().maybeConsume(id, consumer);
        }, batchDuration(events, client.speed ?? getAnimationSpeed()) * 1000);

        get().setClient(id, client => ({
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
        for (const event of queued) get().commitEvent(id, event, true);
        get().setClient(id, client => ({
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
        get().setClient(id, client => client);
    },
});
