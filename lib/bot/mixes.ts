import { RULESET_IDS, RulesetId, isRulesetId } from '../defs/prints';
import { fromEntries, upperFirst } from '../utils';
import { DECK_THEMES, DeckTheme, canMixThemes } from './decks';
import { BOT_LEVELS, BotLevel } from './levels';

export type Mix = readonly DeckTheme[];
export type LevelMixes = Record<BotLevel, Mix[]>;
export type MixPlan = Partial<Record<RulesetId, LevelMixes>>;

export const LEVELS = Object.keys(BOT_LEVELS) as BotLevel[];
export const MIXES_PER_LEVEL = 4;

export const ALL_MIXES: readonly Mix[] = Array.from({ length: 2 ** DECK_THEMES.length - 1 }, (_, i) => fromBits(i + 1));
export const getMixes = (ruleset: RulesetId) => ALL_MIXES.filter(mix => canMixThemes(ruleset, mix));

function fromBits(bits: number): Mix {
    return DECK_THEMES.filter((_, i) => bits & 1 << i);
}

function toBits(mix: Mix): number {
    return DECK_THEMES.reduce((bits, theme, i) => mix.includes(theme) ? bits | 1 << i : bits, 0);
}

export const isSameMix = (a: Mix, b: Mix) => toBits(a) === toBits(b);
export const getMixName = (mix: Mix) => mix.map(upperFirst).join(' ');

export function encodeMixPlan(plan: MixPlan): string {
    return RULESET_IDS.flatMap(ruleset => {
        const levels = plan[ruleset];
        if (!levels) return [];
        return `${ruleset}:${LEVELS.map(level => levels[level].map(mix => toBits(mix).toString(16)).join('')).join('-')}`;
    }).join('_');
}

export function parseMixPlan(code: string): MixPlan | null {
    const plan: MixPlan = {};
    for (const part of code.replace(/\s+/g, '').split('_')) {
        const [ruleset, digits, ...rest] = part.split(':');
        const levels = digits?.split('-');
        if (rest.length || !isRulesetId(ruleset) || plan[ruleset] || levels?.length !== LEVELS.length) return null;
        const isValid = levels.every(level => level.length === MIXES_PER_LEVEL && /^[1-9a-f]+$/.test(level) && new Set(level).size === level.length);
        if (!isValid) return null;
        const mixes: LevelMixes = fromEntries(LEVELS.map((level, i) => [level, [...levels[i]].map(bits => fromBits(parseInt(bits, 16)))]));
        if (!LEVELS.every(level => mixes[level].every(mix => canMixThemes(ruleset, mix)))) return null;
        plan[ruleset] = mixes;
    }
    return plan;
}

interface DraftedDeck { ruleset: string; themes: Mix }

export function planRedraft<Deck extends DraftedDeck>(decks: readonly Deck[], ruleset: RulesetId, mixes: readonly Mix[]) {
    const old = decks.filter(deck => deck.ruleset === ruleset);
    const redrafted = mixes.flatMap(mix => old.find(deck => isSameMix(deck.themes, mix)) ?? []);
    return {
        redrafted,
        added: mixes.filter(mix => !redrafted.some(deck => isSameMix(deck.themes, mix))),
        removed: old.filter(deck => !redrafted.includes(deck)),
    };
}
