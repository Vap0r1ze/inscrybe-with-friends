import type { Card } from '../engine/Card';
import type { CardContext } from '../engine/Effects';
import type { Event } from '../engine/Events';
import { lists } from '../engine/utils';

export type TraitParamMap = {
    growsOnDeath: [power: number, health: number];
    nineLives: [sacs: number, print: string];
    awakens: [asleep: string, awake: string];
};
export type Trait = keyof TraitParamMap;

export interface TraitDef<Params> {
    /** Runs when an effect copies a card with this trait. `copy` starts with its print's stats and the original's sigils. */
    onCopy?(copy: Card, original: Readonly<Card>, event: Readonly<Event>, params: Params): void;
    onSpared?(ctx: CardContext, params: Params): void;
}

/**
 * Hidden effects that belong to a card's print. Unlike sigils they have no icon and can't be
 * added, removed or copied; the print's `desc` explains them.
 */
const TRAITS: { [T in Trait]: TraitDef<TraitParamMap[T]> } = {
    /** Permanently gains power and health each time it perishes, if something brings it back. */
    growsOnDeath: {
        onCopy(copy, original, event, [morePower, moreHealth]) {
            const died = event.type === 'perish';
            const [health, power] = original.state.growth ?? [0, 0];
            copy.state.growth = [health + (died ? moreHealth : 0), power + (died ? morePower : 0)];
            copy.state.health += copy.state.growth[0];
            if (typeof copy.state.power === 'number') copy.state.power += copy.state.growth[1];
        },
    },
    nineLives: {
        onSpared(ctx, [sacs, print]) {
            if ((ctx.card.state.sacs ?? 0) + 1 < sacs) ctx.prependEvent('count', { pos: ctx.fieldPos, what: 'sacs' });
            else ctx.prependEvent('transform', { pos: ctx.fieldPos, card: ctx.initCard(print) });
        },
    },
    awakens: {
        onSpared(ctx, [asleep, awake]) {
            const { card, cardPrint } = ctx;
            const next = ctx.initCard(card.print === awake ? asleep : awake);
            const extraSigils = lists.subtract(card.state.sigils, cardPrint.sigils ?? []);
            const power = typeof card.state.power === 'number' && typeof cardPrint.power === 'number' && typeof next.state.power === 'number'
                ? next.state.power + card.state.power - cardPrint.power
                : next.state.power;
            const health = next.state.health + card.state.health - cardPrint.health;
            const state = { ...card.state, power, health, sigils: [...next.state.sigils, ...extraSigils] };
            ctx.prependEvent('transform', { pos: ctx.fieldPos, card: { ...next, state } });
        },
    },
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const traits: Record<Trait, TraitDef<any>> = TRAITS;
