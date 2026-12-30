import { RulesetId, rulesets } from '../defs/prints';
import { hasSideDecks } from '../engine/Card';

interface FuelPool {
    pool: readonly string[];
    size: number;
}

const getMainFuel = (energyCard: string): readonly FuelPool[] => [
    { pool: ['squirrel'], size: 12 },
    { pool: ['skeleton'], size: 16 },
    { pool: [energyCard], size: 2 },
    { pool: ['moxG', 'moxO', 'moxB'], size: 8 },
];
const MAIN_FUEL: Partial<Record<RulesetId, readonly FuelPool[]>> = {
    vanilla: getMainFuel('emptyVessel'),
    rescrypted: getMainFuel('leapingBot'),
};

export const FUEL_AMOUNTS: readonly number[] = [2, 4, 6, 8, 10, 12, 14, 16, 18, 20];

export const getFuelPools = (ruleset: RulesetId): readonly FuelPool[] => (
    hasSideDecks(rulesets[ruleset]) ? Object.values(rulesets[ruleset].sideDecks)
        : MAIN_FUEL[ruleset] ?? []
);
