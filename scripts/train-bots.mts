// Rates every card by how much more often random decks win with it, and saves that for drafting bot decks:
//   pnpm bots:train [games]
// Takes a few minutes. Run it again after changing cards, sigils or how bots think.
import { writeFileSync } from 'node:fs';
import randGen from 'seed-random';
import { CardRatings, DECK_THEMES, THEME_SIDE_CARDS, getThemePool, randomDeck } from '../lib/bot/decks';
import { pickOne } from '../lib/bot/guess';
import { Player, playMatch } from '../lib/bot/match';
import { chooseMove } from '../lib/bot/search';
import { fromEntries } from '../lib/utils';
import { inParallel } from './parallel.mjs';

interface Entry { side: string; cards: string[]; won: boolean }

const RULESET = 'imfComp';
const OUT = new URL('../lib/bot/card-ratings.json', import.meta.url);
const games = Number(process.argv[2] ?? 4800);

// Plays well enough to use most cards, while staying fast
const player: Player = (view, rand) => chooseMove(view, { depth: 6, width: 2, guesses: 1, reply: false, temperature: 0 }, rand);

const results = await inParallel(async (worker, workers) => {
    const entries: Entry[] = [];
    for (let game = worker; game < games; game += workers) {
        const seed = `train:${game}`;
        const rand = randGen(`${seed}:decks`);
        const [first, second] = [pickOne(DECK_THEMES, rand), pickOne(DECK_THEMES, rand)];
        const decks = { player: randomDeck(RULESET, [first], rand), opposing: randomDeck(RULESET, [second], rand) };
        const { winner } = await playMatch(decks, { player, opposing: player }, seed, RULESET);
        if (!winner) continue;
        entries.push(
            { side: decks.player.side[0], cards: decks.player.main, won: winner === 'player' },
            { side: decks.opposing.side[0], cards: decks.opposing.main, won: winner === 'opposing' },
        );
    }
    return entries;
});

if (results) {
    const entries = results.flat();
    // Pulls ratings of cards seen in few games toward 0
    const DOUBT = 50;
    const ratings = fromEntries(DECK_THEMES.flatMap(theme => THEME_SIDE_CARDS[theme].map(side => {
        const mine = entries.filter(entry => entry.side === side);
        const winRate = mine.filter(entry => entry.won).length / mine.length;
        console.log(`${theme} (${side}): ${mine.length} decks won ${Math.round(winRate * 100)}% of their games`);
        const rated = getThemePool(RULESET, theme, side).map(id => {
            const using = mine.filter(entry => entry.cards.includes(id));
            const extraWins = using.filter(entry => entry.won).length - winRate * using.length;
            return [id, Math.round(1000 * extraWins / (using.length + DOUBT)) / 1000] as const;
        }).sort((a, b) => b[1] - a[1]);
        console.log(`  best: ${rated.slice(0, 5).map(([id]) => id).join(', ')}; worst: ${rated.slice(-5).map(([id]) => id).join(', ')}`);
        return [side, fromEntries(rated)];
    })));
    writeFileSync(OUT, `${JSON.stringify({ [RULESET]: ratings } satisfies CardRatings, null, 4)}\n`);
}
