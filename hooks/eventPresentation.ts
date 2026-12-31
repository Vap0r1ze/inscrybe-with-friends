import type { Event } from '@/lib/engine/Events';
import type { Fight } from '@/lib/engine/Fight';
import type { Sound } from './useAudio';

export interface EventPresentation<T extends Event['type'] = Event['type']> {
    /** Seconds the queue waits on this event at 1x speed. */
    duration: number;
    /** Sound played when the event is applied, or null for none. */
    sound?: (event: Event<T>, fight: Fight<'player'>) => Sound | null;
    /**
     * Nothing on screen moves for it, so it plays together with the quiet events around it
     * instead of holding the queue on its own.
     */
    quiet?: boolean;
    /** What draws it, so a missing visual is easy to spot. */
    shownBy: 'PlayedCard' | 'Projectiles' | 'CardSprite' | 'CardSelection' | 'SigilEffects' | 'HauntedSpace' | 'counters' | 'prompt' | null;
}

type PresentationTable = { [T in Event['type']]: EventPresentation<T> };

/** One entry per engine event: how long it holds the queue, what it sounds like, and what draws it. */
export const eventPresentation: PresentationTable = {
    phase: {
        duration: 0, quiet: true, shownBy: null,
        // The opponent's bell ring isn't an action we send, so play it from the phase change.
        sound: (event, fight) => event.phase === 'pre-attack' && fight.turn.side !== 'player' ? 'bellRing' : null,
    },
    triggerAttack: { duration: 0, quiet: true, shownBy: null },
    attack: { duration: 0.5, shownBy: 'PlayedCard', sound: () => 'attack' },
    shoot: { duration: 0.5, shownBy: 'Projectiles' },
    perish: { duration: 0.2, shownBy: 'PlayedCard', sound: event => event.cause === 'sac' ? 'sac' : 'death' },
    play: { duration: 0.2, shownBy: 'PlayedCard', sound: () => 'blip' },
    move: { duration: 0.5, shownBy: 'PlayedCard', sound: () => 'blip' },
    push: { duration: 0.5, shownBy: 'PlayedCard' },
    transform: { duration: 1, shownBy: 'PlayedCard' },
    flip: { duration: 0.5, shownBy: 'CardSprite' },
    draw: { duration: 0.2, shownBy: 'CardSelection', sound: () => 'blip' },
    discardHand: { duration: 0.3, shownBy: 'CardSelection', sound: () => 'blip' },
    lifeLoss: { duration: 0.2, shownBy: 'counters', sound: () => 'loseLife' },
    points: { duration: 0.2, shownBy: 'counters' },
    returnCard: { duration: 0.2, shownBy: 'CardSelection', sound: () => 'blip' },
    newSigil: { duration: 0.4, shownBy: 'SigilEffects', sound: () => 'blip' },
    loseSigil: { duration: 0.5, shownBy: 'SigilEffects' },
    haunt: { duration: 0.1, quiet: true, shownBy: 'HauntedSpace' },
    reveal: { duration: 0.1, quiet: true, shownBy: 'CardSelection' },
    swapStats: { duration: 0.6, shownBy: 'CardSprite', sound: () => 'blip' },
    // Nothing animates this yet: keep the pause short until it gets a visual.
    heal: { duration: 0.3, shownBy: null },
    stats: { duration: 0.1, quiet: true, shownBy: null },
    altPortrait: { duration: 0.1, quiet: true, shownBy: 'CardSprite' },
    irradiate: { duration: 0.1, quiet: true, shownBy: null },
    bones: { duration: 0.1, quiet: true, shownBy: 'counters' },
    energy: { duration: 0.1, quiet: true, shownBy: 'counters' },
    energySpend: { duration: 0.1, quiet: true, shownBy: 'counters' },
    activate: { duration: 0.1, quiet: true, shownBy: null },
    mustPlay: { duration: 0.1, quiet: true, shownBy: null },
    count: { duration: 0, quiet: true, shownBy: null },
    gems: { duration: 0.1, quiet: true, shownBy: 'counters' },
    ask: { duration: 0, quiet: true, shownBy: null },
    request: { duration: 0.1, quiet: true, shownBy: 'prompt' },
    response: { duration: 0.1, quiet: true, shownBy: 'prompt' },
};

/** Base durations in seconds, at 1x speed. */
export const animationDurations = Object.fromEntries(
    Object.entries(eventPresentation).map(([type, { duration }]) => [type, duration]),
) as Record<Event['type'], number>;

/** Most quiet events played together in one step. */
const MAX_BATCH = 8;

/** The events to play in the next step: one loud event, or a run of quiet ones. */
export function nextBatch(queue: Event[]): Event[] {
    const [first] = queue;
    if (!first) return [];
    if (!eventPresentation[first.type].quiet) return [first];
    let end = 1;
    while (end < queue.length && end < MAX_BATCH && eventPresentation[queue[end].type].quiet) end++;
    return queue.slice(0, end);
}

/** Seconds a batch holds the queue at the given speed. */
export function batchDuration(batch: Event[], speed = 1) {
    const base = Math.max(0, ...batch.map(event => eventPresentation[event.type].duration));
    return base / speed;
}

export function eventSound(event: Event, fight: Fight<'player'>): Sound | null {
    const sound = eventPresentation[event.type].sound as ((event: Event, fight: Fight<'player'>) => Sound | null) | undefined;
    return sound?.(event, fight) ?? null;
}
