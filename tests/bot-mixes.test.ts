import { describe, expect, it } from 'vitest';
import { ALL_MIXES, LEVELS, LevelMixes, MIXES_PER_LEVEL, MixPlan, encodeMixPlan, parseMixPlan, planRedraft } from '@/lib/bot/mixes';
import { RULESET_IDS } from '@/lib/defs/prints';
import { fromEntries } from '@/lib/utils';

const levels: LevelMixes = fromEntries(LEVELS.map((level, i) => [level, ALL_MIXES.slice(i, i + MIXES_PER_LEVEL)]));
const plan: MixPlan = fromEntries(RULESET_IDS.map(ruleset => [ruleset, levels]));

describe('redraft codes', () => {
    it('keep every ruleset, level and mix', () => {
        expect(parseMixPlan(encodeMixPlan(plan))).toEqual(plan);
        expect(parseMixPlan(` ${encodeMixPlan({ vanilla: levels })}\n`)).toEqual({ vanilla: levels });
    });

    it.each(['', 'vanilla', 'vanilla:1234', 'vanilla:1234-1234-1234-123', 'vanilla:1234-1234-1234-1233', 'vanilla:1234-1234-1234-1230', 'other:1234-1234-1234-1234'])('turn down %j', code => {
        expect(parseMixPlan(code)).toBeNull();
    });
});

describe('planRedraft', () => {
    it('keeps one deck of each wanted mix and leaves other rulesets alone', () => {
        const deck = (id: string, ruleset: string, ...themes: LevelMixes['easy'][number]) => ({ id, ruleset, themes });
        const decks = [deck('a', 'vanilla', 'blood'), deck('b', 'vanilla', 'blood'), deck('c', 'vanilla'), deck('d', 'imfComp', 'bone')];
        const { redrafted, added, removed } = planRedraft(decks, 'vanilla', [['blood'], ['blood', 'bone']]);
        expect(redrafted.map(({ id }) => id)).toEqual(['a']);
        expect(added).toEqual([['blood', 'bone']]);
        expect(removed.map(({ id }) => id)).toEqual(['b', 'c']);
    });
});
