import type { Card } from '../engine/Card';
import type { Event } from '../engine/Events';

export interface TraitDef {
    /** Runs when an effect copies a card with this trait. `copy` starts with its print's stats and the original's sigils. */
    onCopy?(copy: Card, original: Readonly<Card>, event: Readonly<Event>): void;
}

/**
 * Hidden effects that belong to a card's print. Unlike sigils they have no icon and can't be
 * added, removed or copied; the print's `desc` explains them.
 */
const TRAITS = {
    /** Permanently gains 1 power and 1 health each time it perishes, if something brings it back. */
    growsOnDeath: {
        onCopy(copy, original, event) {
            const gain = event.type === 'perish' ? 1 : 0;
            const [health, power] = original.state.growth ?? [0, 0];
            copy.state.growth = [health + gain, power + gain];
            copy.state.health += copy.state.growth[0];
            if (typeof copy.state.power === 'number') copy.state.power += copy.state.growth[1];
        },
    },
} satisfies Record<string, TraitDef>;

export type Trait = keyof typeof TRAITS;
export const traits: Record<Trait, TraitDef> = TRAITS;
