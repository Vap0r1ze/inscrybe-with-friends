import { CardPrint } from '../engine/Card';
import { entries } from '../utils';
import { RulesetId, rulesets } from './prints';

export type Temple = NonNullable<CardPrint['scrybe']>;
export const TEMPLES = ['nature', 'undead', 'techno', 'magick'] as const satisfies Temple[];
export const TEMPLE_NAMES: Record<Temple, string> = {
    nature: 'Beastly',
    undead: 'Undead',
    techno: 'Techno',
    magick: 'Magick',
};

const getRarity = ({ rare, abundant }: CardPrint) => rare ? 0 : abundant ? 2 : 1;

function getCostAmount({ cost }: CardPrint): number {
    if (!cost) return 0;
    if (cost.type !== 'mox') return cost.amount;
    let gems = 0;
    for (let left = cost.needs; left; left >>= 1) gems += left & 1;
    return gems;
}

const getGems = ({ cost }: CardPrint) => cost?.type === 'mox' ? cost.needs : 0;

export function comparePrints(a: CardPrint, b: CardPrint): number {
    return getRarity(a) - getRarity(b) || getCostAmount(b) - getCostAmount(a) || getGems(a) - getGems(b) || a.name.localeCompare(b.name);
}

export function getTemplePrints(ruleset: RulesetId): { temple: Temple; ids: string[] }[] {
    const prints = entries(rulesets[ruleset].prints).filter(([, print]) => !print.banned).sort(([, a], [, b]) => comparePrints(a, b));
    return TEMPLES.map(temple => ({ temple, ids: prints.filter(([, print]) => print.scrybe === temple).map(([id]) => id) }));
}
