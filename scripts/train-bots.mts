// Rates every card by how much more often decks win for each copy of it, and saves that for drafting bot decks:
//   pnpm bots:train [games per round] [rounds]
//   pnpm bots:train <card> [more cards]
// The first round plays random decks. Later ones play decks drafted with the ratings so far, since a card that's good
// among random ones can be worse than what a drafted deck would hold instead.
// Run it again after changing cards, sigils or how bots think. If only a card or two changed, name them (by id, like
// blackGoat) to rate just those in well under a minute. The other ratings stay as they are, so rate everything again
// after a bigger update.
import { readFileSync, writeFileSync } from 'node:fs';
import lodash from 'lodash';
import { seedRandom } from '../lib/seedRandom';
import cardRatings from '../lib/bot/card-ratings.json';
import { CardRatings, DECK_THEMES, DeckTheme, THEME_SIDE_CARDS, draftDeck, getThemePool, randomDeck } from '../lib/bot/decks';
import { Rand, pickOne } from '../lib/bot/guess';
import { playMatch } from '../lib/bot/match';
import { createPlanner } from '../lib/bot/planner';
import { rulesets } from '../lib/defs/prints';
import { DeckCards } from '../lib/engine/Deck';
import { FightSide } from '../lib/engine/Fight';
import { fromEntries } from '../lib/utils';
import { inParallel } from './parallel.mjs';

const { groupBy, mapValues, mean, sum } = lodash;

interface Entry { side: string; cards: string[]; against: string; won: boolean }
type Ratings = Record<string, Record<string, number>>;

const RULESET = 'imfComp';
const OUT = new URL('../lib/bot/card-ratings.json', import.meta.url);
const args = process.argv.slice(2);
/** Cards to rate on their own, or none to rate them all. */
const named = args.some(arg => !Number(arg)) ? args : [];
const [games = 8000, rounds = 5] = named.length ? [] : args.map(Number);
/** High enough that drafts still try the cards that are rated a little lower. */
const DRAFT_NOISE = 0.04;
// Pulls ratings of cards seen in few games toward 0
const DOUBT = 50;

// Plays well enough to use most cards, while staying fast
const newPlayer = () => createPlanner({ depth: 6, width: 2 });
const play = (decks: Record<FightSide, DeckCards>, seed: string) => (
    playMatch(decks, { player: newPlayer(), opposing: newPlayer() }, seed, RULESET)
);

// Each round's workers start afresh, so they draft with the ratings the round before it saved
const makeDeck = (round: number, theme: DeckTheme, rand: Rand) => round
    ? draftDeck(RULESET, [theme], DRAFT_NOISE, rand)
    : randomDeck(RULESET, [theme], rand);

const playRound = (round: number) => inParallel(async (worker, workers) => {
    const entries: Entry[] = [];
    for (let game = worker; game < games; game += workers) {
        const seed = `train:${round}:${game}`;
        const rand = seedRandom(`${seed}:decks`);
        const [first, second] = [pickOne(DECK_THEMES, rand), pickOne(DECK_THEMES, rand)];
        const decks = { player: makeDeck(round, first, rand), opposing: makeDeck(round, second, rand) };
        const { winner } = await play(decks, seed);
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

function saveRatings(ratings: Ratings) {
    const saved: CardRatings = JSON.parse(readFileSync(OUT, 'utf8'));
    writeFileSync(OUT, `${JSON.stringify({ ...saved, [RULESET]: ratings } satisfies CardRatings, null, 4)}\n`);
}

/** A side deck's ratings, best first. */
const sortRatings = (rated: (readonly [string, number])[]) => fromEntries(rated.sort((a, b) => b[1] - a[1]));

async function rateAll() {
    let ratings: Ratings = {};
    // Workers only play the round they were started for
    for (let round = Number(process.env.ROUND ?? 0); round < rounds; round++) {
        process.env.ROUND = String(round);
        const results = await playRound(round);
        if (!results) return;

        const entries = results.flat();
        console.log(`Round ${round + 1} of ${rounds}`);
        ratings = fromEntries(DECK_THEMES.flatMap(theme => THEME_SIDE_CARDS[theme].map(side => {
            const mine = entries.filter(entry => entry.side === side);
            console.log(`${theme} (${side}): ${mine.length} decks won ${Math.round(getWinRate(mine) * 100)}% of their games`);
            // Some kinds of deck beat others whatever cards they hold, so each game counts by how it went for that pairing
            const usual = mapValues(groupBy(mine, 'against'), getWinRate);
            const rated = sortRatings(getThemePool(RULESET, theme, side)
                .map(id => [id, Math.round(1000 * ((ratings[side]?.[id] ?? 0) + rateCard(id, mine, usual))) / 1000]));
            const ids = Object.keys(rated);
            console.log(`  best: ${ids.slice(0, 5).join(', ')}; worst: ${ids.slice(-5).join(', ')}`);
            return [side, rated];
        })));
        saveRatings(ratings);
    }
}

/** Enough to be about 0.02 off at most, which is no more than luck changes ratings when they're all made again. */
const NAMED_GAMES = 2500;

/** How decks did that all hold a card, or all don't. */
interface Tally { games: number; wins: number; copies: number; /** Ratings of their other cards, added up. */ others: number }

/**
 * Rates cards by playing the same drafted decks with and without each one. Rounds like the ones above can't tell how
 * a card changed if its old rating puts it in every deck, or in none.
 */
async function rateNamed(ids: string[]) {
    const old: Ratings = (cardRatings as CardRatings)[RULESET] ?? {};
    const pairs = ids.flatMap(id => DECK_THEMES.flatMap(theme => (
        THEME_SIDE_CARDS[theme].filter(side => getThemePool(RULESET, theme, side).includes(id)).map(side => ({ id, theme, side }))
    )));
    const missing = ids.filter(id => !pairs.some(pair => pair.id === id));
    if (missing.length) {
        const isCard = (id: string) => id in rulesets[RULESET].prints;
        for (const id of missing) console.error(isCard(id) ? `Bots never put ${id} in a deck` : `${RULESET} has no card with the id ${id}`);
        process.exitCode = 1;
        return;
    }

    const results = await inParallel(async (worker, workers) => {
        const tallies: Record<'with' | 'without', Tally>[] = [];
        for (const { id, theme, side } of pairs) {
            const tally = {
                with: { games: 0, wins: 0, copies: 0, others: 0 },
                without: { games: 0, wins: 0, copies: 0, others: 0 },
            };
            for (let game = worker; game < NAMED_GAMES; game += workers) {
                // Both decks of a pair meet the same opponent, with the same luck
                const seed = `card:${id}:${side}:${game >> 1}`;
                const kind = game % 2 ? 'without' : 'with';
                const rand = seedRandom(`${seed}:decks`);
                const against = draftDeck(RULESET, [pickOne(DECK_THEMES, rand)], DRAFT_NOISE, rand);
                const forced = { [RULESET]: { ...old, [side]: { ...old[side], [id]: kind === 'with' ? Infinity : -Infinity } } };
                let deck: DeckCards;
                do deck = draftDeck(RULESET, [theme], DRAFT_NOISE, rand, forced);
                while (deck.side[0] !== side);

                const seat: FightSide = (game >> 1) % 2 ? 'player' : 'opposing';
                const { winner } = await play(seat === 'player' ? { player: deck, opposing: against } : { player: against, opposing: deck }, seed);
                if (!winner) continue;
                const group = tally[kind];
                group.games++;
                if (winner === seat) group.wins++;
                for (const card of deck.main) {
                    if (card === id) group.copies++;
                    else group.others += old[side]?.[card] ?? 0;
                }
            }
            tallies.push(tally);
        }
        return tallies;
    });
    if (!results) return;

    const ratings: Ratings = { ...old };
    for (const [i, { id, theme, side }] of pairs.entries()) {
        const total = (kind: 'with' | 'without', key: keyof Tally) => sum(results.map(tallies => tallies[i][kind][key]));
        const perGame = (kind: 'with' | 'without', key: keyof Tally) => total(kind, key) / total(kind, 'games');
        const copies = perGame('with', 'copies');
        // What the card adds is on top of the cards it takes the place of
        const gain = perGame('with', 'wins') - perGame('without', 'wins');
        const rating = Math.round(1000 * (gain + perGame('without', 'others') - perGame('with', 'others')) / copies) / 1000;
        const percent = (kind: 'with' | 'without') => `${(100 * perGame(kind, 'wins')).toFixed(1)}%`;
        console.log(`${id} in ${theme} decks (${side}): ${old[side]?.[id] ?? 'not rated'} -> ${rating}. Decks won ${percent('with')} of games with it, ${percent('without')} without`);
        ratings[side] = sortRatings(getThemePool(RULESET, theme, side).map(card => [card, card === id ? rating : ratings[side]?.[card] ?? 0]));
    }
    saveRatings(ratings);
}

await (named.length ? rateNamed(named) : rateAll());
