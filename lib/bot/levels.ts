import { isEqual, upperFirst } from '../utils';
import type { BotSettings } from './search';

/** How the difficulty levels think. Their decks are picked separately, so a level plays the same whatever its deck. */
export const BOT_LEVELS = {
    easy: { depth: 2, width: 2, guesses: 1, reply: false, temperature: 4 },
    normal: { depth: 6, width: 3, guesses: 1, reply: false, temperature: 2 },
    hard: { depth: 8, width: 8, guesses: 1, reply: false, temperature: 1 },
    master: { depth: 8, width: 8, guesses: 4, reply: true, temperature: 0 },
} satisfies Record<string, BotSettings>;

export type BotLevel = keyof typeof BOT_LEVELS;

export function isBotLevel(name: string): name is BotLevel {
    return Object.hasOwn(BOT_LEVELS, name);
}

const findLevel = (settings: BotSettings) => Object.values(BOT_LEVELS).findIndex(preset => isEqual(preset, settings));

export function getLevel(settings: BotSettings): BotLevel | null {
    return (Object.keys(BOT_LEVELS) as BotLevel[])[findLevel(settings)] ?? null;
}

/** What to call a bot that thinks like this: its level's name, or "Custom" if its settings were changed. */
export function getLevelName(settings: BotSettings): string {
    return upperFirst(getLevel(settings) ?? 'custom');
}

/** For listing bots from easy to hard, with custom ones last. */
export function getLevelRank(settings: BotSettings): number {
    const level = findLevel(settings);
    return level < 0 ? Infinity : level;
}

/**
 * The noise to draft decks with for a bot that thinks like this (see `draftDeck`), or null for a deck of random
 * cards. Stronger bots get decks closer to the best one, with a little left so their decks aren't all the same.
 */
export function getDraftNoise(settings: BotSettings): number | null {
    if (settings.depth <= 2) return null;
    if (settings.temperature <= 0) return 0.008;
    return settings.temperature <= 1 ? 0.03 : 0.08;
}
