import type { Event } from '@/lib/engine/Events';
import type { FightSide } from '@/lib/engine/Fight';
import { animationDurations } from '@/hooks/eventPresentation';
import { getAnimationSpeed } from '@/hooks/useSettings';

/** Board rows from top to bottom: the opponent's row is 0, yours is 1. */
export const rowIndex = (side: FightSide) => side === 'opposing' ? 0 : 1;

/** Distance in game pixels from one board row to the next. */
export const ROW_PITCH_EM = 64;

/** How far an attacker leans sideways per lane it attacks across, in game pixels. */
export const ATTACK_LEAN_EM = 1;

/** Where in an attack the blow lands and the target starts to shake, as a fraction of its duration. */
export const ATTACK_IMPACT = 3 / 5;

export const SHOT_IMPACT = 5 / 6;

/** Seconds an event's animation lasts at the player's speed. */
export function eventSeconds(type: Event['type']) {
    return animationDurations[type] / getAnimationSpeed();
}
