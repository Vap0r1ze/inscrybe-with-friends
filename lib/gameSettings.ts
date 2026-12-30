import { z } from 'zod';
import { RulesetId, rulesets } from './defs/prints';
import { FightFeatures, FightOptions } from './engine/Fight';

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
    secondPlayerDraws: z.boolean().default(true),
});
export type GameSettings = z.infer<typeof zGameSettings>;

export const DEFAULT_GAME_SETTINGS: GameSettings = {
    lives: 2,
    startingHand: 3,
    hammersPerTurn: 1,
    starvation: true,
    fairHand: true,
    deckRestrictions: true,
    secondPlayerDraws: true,
};

export const getDefaultSettings = (ruleset: RulesetId): GameSettings => ({ ...DEFAULT_GAME_SETTINGS, ...rulesets[ruleset].settings });

export function toFightOptions(settings: GameSettings, ruleset: RulesetId = 'imfComp'): FightOptions {
    const { lives, startingHand, hammersPerTurn, starvation, fairHand, secondPlayerDraws } = settings;
    return {
        ruleset,
        lanes: 4,
        lives,
        startingHand,
        hammersPerTurn,
        features: [
            ...(starvation ? [FightFeatures.Starvation] : []),
            ...(fairHand ? [FightFeatures.FairHand] : []),
            ...(secondPlayerDraws === false ? [FightFeatures.NoSecondDraw] : []),
        ],
    };
}

export const defaultFightOptions = (ruleset: RulesetId = 'imfComp') => toFightOptions(getDefaultSettings(ruleset), ruleset);

/** What differs from the ruleset's default settings, in a few words each. */
export function describeChanges(settings: GameSettings, ruleset: RulesetId = 'imfComp'): string[] {
    const { lives, startingHand, hammersPerTurn, starvation, fairHand, deckRestrictions, secondPlayerDraws } = settings;
    const base = getDefaultSettings(ruleset);
    return [
        lives !== base.lives && `${lives} ${lives === 1 ? 'life' : 'lives'}`,
        startingHand !== base.startingHand && `${startingHand} card opening hand`,
        hammersPerTurn !== base.hammersPerTurn && (hammersPerTurn === -1 ? 'Unlimited hammers' : 'No hammer'),
        starvation !== base.starvation && (starvation ? 'Starvation' : 'No starvation'),
        fairHand !== base.fairHand && 'No fair hands',
        deckRestrictions !== base.deckRestrictions && 'No deck restrictions',
        secondPlayerDraws !== base.secondPlayerDraws && (secondPlayerDraws ? 'Second player draws first turn' : 'No first turn draws'),
    ].filter(change => change !== false);
}
