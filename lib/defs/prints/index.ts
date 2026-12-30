import { CardPrint, Ruleset, SideDeck } from '../../engine/Card';
import { IMF_COMP } from './imfComp';
import { RESCRYPTED } from './rescrypted';
import { VANILLA } from './vanilla';

const RULESETS = {
    imfComp: IMF_COMP,
    vanilla: VANILLA,
    rescrypted: RESCRYPTED,
} satisfies Record<string, Ruleset<true>>;

export type RulesetId = keyof typeof RULESETS;
export const RULESET_IDS = Object.keys(RULESETS) as [RulesetId, ...RulesetId[]];
/** Every card id in any ruleset. */
export type PrintId = { [R in RulesetId]: keyof typeof RULESETS[R]['prints'] & string }[RulesetId];

export const rulesets: Record<RulesetId, Ruleset> = RULESETS;

export function isRulesetId(id: string): id is RulesetId {
    return Object.hasOwn(RULESETS, id);
}

// Check references between cards & fill in defaults. Sigil params are checked in tests/rulesets.test.ts,
// since importing sigils here would create a circular import.
for (const { prints, sideDecks } of Object.values(rulesets)) {
    for (const [id, card] of Object.entries(prints) as [string, CardPrint][]) {
        if (card.evolution && !Object.hasOwn(prints, card.evolution))
            throw new Error(`Card ${card.name} references invalid evolution ${card.evolution}`);
        if (!card.portrait) card.portrait = id;
        if (card.rare) {
            if (card.noSac) card.face ??= 'rare_terrain';
            else card.face ??= 'rare';
            if (card.scrybe) card.frame ??= `${card.scrybe}_frame`;
        }
        if (card.noSac) card.face ??= 'terrain';
    }
    for (const [, sideDeck] of Object.entries(sideDecks) as [string, SideDeck][]) {
        const missing = sideDeck.pool.find(id => !Object.hasOwn(prints, id));
        if (missing) throw new Error(`Side deck ${sideDeck.name} references invalid print ${missing}`);
    }
}
