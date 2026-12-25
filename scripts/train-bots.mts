// Rates every card by how much more often decks win for each copy of it, and saves that for drafting bot decks:
//   pnpm bots:train [games per round] [rounds]
// The first round plays random decks. Later ones play decks drafted with the ratings so far, since a card that's good
// among random ones can be worse than what a drafted deck would hold instead.
// Run it again after changing cards, sigils or how bots think.
import { readFileSync, writeFileSync } from 'node:fs';
import lodash from 'lodash';
import randGen from 'seed-random';
import { CardRatings, DECK_THEMES, DeckTheme, THEME_SIDE_CARDS, draftDeck, getThemePool, randomDeck } from '../lib/bot/decks';
import { Rand, pickOne } from '../lib/bot/guess';
import { Player, playMatch } from '../lib/bot/match';
import { chooseMove } from '../lib/bot/search';
import { fromEntries } from '../lib/utils';
import { inParallel } from './parallel.mjs';

const { groupBy, mapValues, mean, sum } = lodash;

interface Entry { side: string; cards: string[]; against: string; won: boolean }
type Ratings = Record<string, Record<string, number>>;

const RULESET = 'imfComp';
const OUT = new URL('../lib/bot/card-ratings.json', import.meta.url);
const [games = 8000, rounds = 5] = process.argv.slice(2).map(Number);
/** High enough that drafts still try the cards that are rated a little lower. */
const DRAFT_NOISE = 0.04;
// Pulls ratings of cards seen in few games toward 0
const DOUBT = 50;

// Plays well enough to use most cards, while staying fast
const player: Player = (view, rand) => chooseMove(view, { depth: 6, width: 2, guesses: 1, reply: false, temperature: 0 }, rand);

// Each round's workers start afresh, so they draft with the ratings the round before it saved
const makeDeck = (round: number, theme: DeckTheme, rand: Rand) => round
    ? draftDeck(RULESET, [theme], DRAFT_NOISE, rand)
    : randomDeck(RULESET, [theme], rand);

const playRound = (round: number) => inParallel(async (worker, workers) => {
    const entries: Entry[] = [];
    for (let game = worker; game < games; game += workers) {
        const seed = `train:${round}:${game}`;
        const rand = randGen(`${seed}:decks`);
        const [first, second] = [pickOne(DECK_THEMES, rand), pickOne(DECK_THEMES, rand)];
        const decks = { player: makeDeck(round, first, rand), opposing: makeDeck(round, second, rand) };
        const { winner } = await playMatch(decks, { player, opposing: player }, seed, RULESET);
        if (!winner) continue;
        entries.push(
            { side: decks.player.side[0], cards: decks.player.main, against: decks.opposing.side[0], won: winner === 'player' },
            { side: decks.opposing.side[0], cards: decks.opposing.main, against: decks.player.side[0], won: winner === 'opposing' },
        );
    }
    return entries;
});

const getWinRate = (entries: Entry[]) => entries.filter(entry => entry.won).length / entries.length;

/** How many more games decks with this side card won for each copy of a card, compared to their other cards. */
function rateCard(id: string, entries: Entry[], usual: Record<string, number>): number {
    const copies = entries.map(({ cards }) => cards.filter(card => card === id).length);
    const average = mean(copies);
    const extraWins = sum(entries.map(({ against, won }, i) => (copies[i] - average) * (Number(won) - usual[against])));
    const spread = sum(copies.map(count => (count - average) ** 2));
    return extraWins / (spread + DOUBT);
}

let ratings: Ratings = {};
// Workers only play the round they were started for
for (let round = Number(process.env.ROUND ?? 0); round < rounds; round++) {
    process.env.ROUND = String(round);
    const results = await playRound(round);
    if (!results) break;

    const entries = results.flat();
    console.log(`Round ${round + 1} of ${rounds}`);
    ratings = fromEntries(DECK_THEMES.flatMap(theme => THEME_SIDE_CARDS[theme].map(side => {
        const mine = entries.filter(entry => entry.side === side);
        console.log(`${theme} (${side}): ${mine.length} decks won ${Math.round(getWinRate(mine) * 100)}% of their games`);
        // Some kinds of deck beat others whatever cards they hold, so each game counts by how it went for that pairing
        const usual = mapValues(groupBy(mine, 'against'), getWinRate);
        const rated = getThemePool(RULESET, theme, side)
            .map(id => [id, Math.round(1000 * ((ratings[side]?.[id] ?? 0) + rateCard(id, mine, usual))) / 1000] as const)
            .sort((a, b) => b[1] - a[1]);
        console.log(`  best: ${rated.slice(0, 5).map(([id]) => id).join(', ')}; worst: ${rated.slice(-5).map(([id]) => id).join(', ')}`);
        return [side, fromEntries(rated)];
    })));
    const saved: CardRatings = JSON.parse(readFileSync(OUT, 'utf8'));
    writeFileSync(OUT, `${JSON.stringify({ ...saved, [RULESET]: ratings } satisfies CardRatings, null, 4)}\n`);
}
