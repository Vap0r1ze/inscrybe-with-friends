import type { Card, CardPrint, CardState, Ruleset } from '../engine/Card';
import type { CardContext, ReaderCardContext } from '../engine/Effects';
import type { Event } from '../engine/Events';
import type { Sigil } from './sigils';

export type TraitParamMap = {
    growsOnDeath: [power: number, health: number];
    nineLives: [sacs: number, print: string];
    awakens: [power: number, sigil: Sigil];
    changesArms: [];
};
export type Trait = keyof TraitParamMap;

export interface TraitDef<Params> {
    /** Runs when an effect copies a card with this trait. `copy` starts with its print's stats and the original's sigils. */
    onCopy?(copy: Card, original: Readonly<Card>, event: Readonly<Event>, params: Params): void;
    onSpared?(ctx: CardContext, params: Params): void;
    onSwapped?(ctx: ReaderCardContext, params: Params): void;
    whileAlt?(print: Readonly<CardPrint>, params: Params): Pick<CardPrint, 'power'>;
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
        whileAlt({ power }, [morePower]) {
            return { power: typeof power === 'number' ? power + morePower : power };
        },
        onSpared(ctx, [morePower, sigil]) {
            const { card: { state }, fieldPos: pos } = ctx;
            const shown = !state.altPortrait;
            ctx.prependEvent('altPortrait', { pos, shown });
            if (typeof state.power === 'number') ctx.prependEvent('stats', { pos, power: state.power + (shown ? morePower : -morePower) });
            if (shown) ctx.prependEvent('newSigil', { pos: ['field', pos], sigil });
            else ctx.prependEvent('loseSigil', { pos, sigil });
        },
        onCopy(copy, original, event, [morePower]) {
            if (!original.state.altPortrait) return;
            copy.state.altPortrait = true;
            if (typeof copy.state.power === 'number') copy.state.power += morePower;
        },
    },
    changesArms: {
        onSwapped(ctx) {
            ctx.createEvent('altPortrait', { pos: ctx.fieldPos, shown: !ctx.card.state.altPortrait });
        },
    },
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const traits: Record<Trait, TraitDef<any>> = TRAITS;

export function getCurrentPrint(print: CardPrint, state: CardState | undefined, traitParams: Ruleset['traitParams']): CardPrint {
    if (!state?.altPortrait) return print;
    return (print.traits ?? []).reduce<CardPrint>((current, trait) => ({ ...current, ...traits[trait].whileAlt?.(current, traitParams[trait]) }), print);
}
