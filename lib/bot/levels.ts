import type { BotSettings } from './search';

/** How the difficulty levels think. Their decks are picked separately, so a level plays the same whatever its deck. */
export const BOT_LEVELS = {
    easy: { depth: 1, width: 1, guesses: 1, reply: false, temperature: 1.5 },
    normal: { depth: 8, width: 3, guesses: 1, reply: false, temperature: 0.75 },
    hard: { depth: 8, width: 8, guesses: 1, reply: false, temperature: 0 },
    master: { depth: 8, width: 8, guesses: 4, reply: true, temperature: 0 },
} satisfies Record<string, BotSettings>;

export type BotLevel = keyof typeof BOT_LEVELS;

export function isBotLevel(name: string): name is BotLevel {
    return Object.hasOwn(BOT_LEVELS, name);
}
