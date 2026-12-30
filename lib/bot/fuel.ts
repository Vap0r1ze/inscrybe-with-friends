import { RulesetId, rulesets } from '../defs/prints';
import { hasSideDecks } from '../engine/Card';

interface FuelPool {
    pool: readonly string[];
    size: number;
}

const MAIN_FUEL: readonly FuelPool[] = [
    { pool: ['squirrel'], size: 12 },
    { pool: ['skeleton'], size: 16 },
    { pool: ['emptyVessel'], size: 2 },
    { pool: ['moxG', 'moxO', 'moxB'], size: 8 },
];

export const FUEL_AMOUNTS: readonly number[] = [2, 4, 6, 8, 10, 12, 14, 16, 18, 20];

export const getFuelPools = (ruleset: RulesetId): readonly FuelPool[] => (
    hasSideDecks(rulesets[ruleset]) ? Object.values(rulesets[ruleset].sideDecks)
        : MAIN_FUEL.filter(({ pool }) => pool.every(id => Object.hasOwn(rulesets[ruleset].prints, id)))
);
