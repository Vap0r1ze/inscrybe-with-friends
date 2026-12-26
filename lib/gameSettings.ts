import { z } from 'zod';
import type { RulesetId } from './defs/prints';
import { FightFeatures, FightOptions } from './engine/Fight';
import { defaultFightOptions } from './online/z';

/** What a player can change about a game before starting it. */
export const zGameSettings = z.object({
    lives: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    startingHand: z.union([z.literal(3), z.literal(4), z.literal(5)]),
    /** -1 for no limit */
    hammersPerTurn: z.union([z.literal(0), z.literal(1), z.literal(-1)]),
    starvation: z.boolean(),
    fairHand: z.boolean(),
    /** Whether decks must follow their ruleset's size and rare limits, and leave out banned cards */
    deckRestrictions: z.boolean(),
});
export type GameSettings = z.infer<typeof zGameSettings>;

export const DEFAULT_GAME_SETTINGS: GameSettings = {
    lives: 2,
    startingHand: 3,
    hammersPerTurn: 1,
    starvation: true,
    fairHand: true,
    deckRestrictions: true,
};

export function toFightOptions(settings: GameSettings, ruleset?: RulesetId): FightOptions {
    const { lives, startingHand, hammersPerTurn, starvation, fairHand } = settings;
    return {
        ...defaultFightOptions(ruleset),
        lives,
        startingHand,
        hammersPerTurn,
        features: [
            ...(starvation ? [FightFeatures.Starvation] : []),
            ...(fairHand ? [FightFeatures.FairHand] : []),
        ],
    };
}

/** What differs from the default settings, in a few words each. */
export function describeChanges(settings: GameSettings): string[] {
    const { lives, startingHand, hammersPerTurn, starvation, fairHand, deckRestrictions } = settings;
    const base = DEFAULT_GAME_SETTINGS;
    return [
        lives !== base.lives && `${lives} ${lives === 1 ? 'life' : 'lives'}`,
        startingHand !== base.startingHand && `${startingHand} card opening hand`,
        hammersPerTurn !== base.hammersPerTurn && (hammersPerTurn === -1 ? 'Unlimited hammers' : 'No hammer'),
        starvation !== base.starvation && 'No starvation',
        fairHand !== base.fairHand && 'No fair hands',
        deckRestrictions !== base.deckRestrictions && 'No deck restrictions',
    ].filter(change => change !== false);
}
