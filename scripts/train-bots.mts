// Rates every card by how much more often decks win for each copy of it, and saves that for drafting bot decks:
//   pnpm bots:train [ruleset] [games per round] [rounds]
//   pnpm bots:train [ruleset] <card> [more cards]
// The ruleset is an id like vanilla, or imfComp when it's left out.
// The first round plays random decks. Later ones play decks drafted with the ratings so far, since a card that's good
// among random ones can be worse than what a drafted deck would hold instead.
// Run it again after changing cards, sigils or how bots think. If only a card or two changed, name them (by id, like
// blackGoat) to rate just those in well under a minute. The other ratings stay as they are, so rate everything again
// after a bigger update.
import { readFileSync, writeFileSync } from 'node:fs';
import lodash from 'lodash';
import { seedRandom } from '../lib/seedRandom';
import cardRatings from '../lib/bot/card-ratings.json';
import { CardRatings, DECK_THEMES, FuelRatings, draftDeck, getDeckFuel, getFuelAmounts, getMixKey, getSideMixes, getThemePool, getThemesKey, randomDeck } from '../lib/bot/decks';
import { Rand, pickOne } from '../lib/bot/guess';
import { Mix, getMixes } from '../lib/bot/mixes';
import { playMatch } from '../lib/bot/match';
import { createPlanner } from '../lib/bot/planner';
import { RulesetId, isRulesetId, rulesets } from '../lib/defs/prints';
import { hasSideDecks } from '../lib/engine/Card';
import { DeckCards } from '../lib/engine/Deck';
import { FightSide } from '../lib/engine/Fight';
import { fromEntries } from '../lib/utils';
import { inParallel } from './parallel.mjs';

const { groupBy, mapValues, mean, sum } = lodash;

interface Entry { themes: Mix; fuel: number; sides: string[]; cards: string[]; against: string; won: boolean }
type Ratings = Record<string, Record<string, number>>;
type Amounts = Record<string, Record<string, number>>;

const OUT = new URL('../lib/bot/card-ratings.json', import.meta.url);
const FUEL_OUT = new URL('../lib/bot/fuel-ratings.json', import.meta.url);
const args = process.argv.slice(2);
const RULESET: RulesetId = args.length && isRulesetId(args[0]) ? args.shift() as RulesetId : 'imfComp';
const MIXES: readonly Mix[] = rulesets[RULESET].deckRules.maxTemples ? getMixes(RULESET) : DECK_THEMES.map(theme => [theme]);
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

const makeDeck = (themes: Mix, rand: Rand, ratings: Ratings | null, amounts: Amounts) => ratings
    ? draftDeck(RULESET, themes, DRAFT_NOISE, rand, { [RULESET]: ratings }, { [RULESET]: amounts })
    : randomDeck(RULESET, themes, rand, true);

function getSides(themes: Mix, fuel: string[]): string[] {
    const key = getMixKey(fuel);
    return themes.map(theme => {
        const keys = getSideMixes(RULESET, theme).map(getMixKey);
        return keys.includes(key) ? key : keys[0];
    });
}
const getKind = (themes: Mix, sides: string[]) => themes.length > 1 ? getThemesKey(themes) : sides[0];
const getPairing = ({ sides, against }: Entry) => `${sides.join(' ')} ${against}`;

/** Plays one game of a round, with decks drafted by `ratings` or random ones without. */
async function playRound({ round, game, ratings, amounts }: { round: number; game: number; ratings: Ratings | null; amounts: Amounts }): Promise<Entry[]> {
    const seed = `train:${round}:${game}`;
    const rand = seedRandom(`${seed}:decks`);
    const [first, second] = [pickOne(MIXES, rand), pickOne(MIXES, rand)];
    const decks = { player: makeDeck(first, rand, ratings, amounts), opposing: makeDeck(second, rand, ratings, amounts) };
    const { winner } = await play(decks, seed);
    if (!winner) return [];
    const fuel = { player: getDeckFuel(RULESET, decks.player), opposing: getDeckFuel(RULESET, decks.opposing) };
    const sides = { player: getSides(first, fuel.player), opposing: getSides(second, fuel.opposing) };
    return [
        { themes: first, fuel: fuel.player.length, sides: sides.player, cards: decks.player.main, against: getKind(second, sides.opposing), won: winner === 'player' },
        { themes: second, fuel: fuel.opposing.length, sides: sides.opposing, cards: decks.opposing.main, against: getKind(first, sides.player), won: winner === 'opposing' },
    ];
}

const getWinRate = (entries: Entry[]) => entries.filter(entry => entry.won).length / entries.length;

/** How many more games decks with this side deck won for each copy of a card, compared to their other cards. */
function rateCard(id: string, entries: Entry[], usual: Record<string, number>): number {
    const copies = entries.map(({ cards }) => cards.filter(card => card === id).length);
    const averages = mapValues(groupBy(entries.map(({ themes }, i) => ({ key: getThemesKey(themes), count: copies[i] })), 'key'), decks => mean(decks.map(({ count }) => count)));
    const extra = entries.map(({ themes }, i) => copies[i] - averages[getThemesKey(themes)]);
    const extraWins = sum(entries.map((entry, i) => extra[i] * (Number(entry.won) - usual[getPairing(entry)])));
    const spread = sum(extra.map(count => count ** 2));
    return extraWins / (spread + DOUBT);
}

function rateAmounts(themes: Mix, entries: Entry[], old: Record<string, number> = {}): Record<string, number> {
    const key = getThemesKey(themes);
    const mine = entries.filter(entry => getThemesKey(entry.themes) === key);
    const usual = mapValues(groupBy(mine, getPairing), getWinRate);
    const amounts = [...new Set(getSideMixes(RULESET, themes.includes('mox') ? 'mox' : themes[0]).flatMap(mix => getFuelAmounts(RULESET, mix)))];
    return fromEntries(amounts.map((amount): [string, number] => {
        const played = mine.filter(entry => entry.fuel === amount);
        const extraWins = sum(played.map(entry => Number(entry.won) - usual[getPairing(entry)]));
        return [`${amount}`, Math.round(1000 * ((old[amount] ?? 0) + extraWins / (played.length + DOUBT))) / 1000];
    }));
}

function saveAmounts(amounts: Amounts) {
    const saved: FuelRatings = JSON.parse(readFileSync(FUEL_OUT, 'utf8'));
    writeFileSync(FUEL_OUT, `${JSON.stringify({ ...saved, [RULESET]: amounts } satisfies FuelRatings, null, 4)}\n`);
}

function saveRatings(ratings: Ratings) {
    const saved: CardRatings = JSON.parse(readFileSync(OUT, 'utf8'));
    writeFileSync(OUT, `${JSON.stringify({ ...saved, [RULESET]: ratings } satisfies CardRatings, null, 4)}\n`);
}

/** A side deck's ratings, best first. */
const sortRatings = (rated: (readonly [string, number])[]) => fromEntries(rated.sort((a, b) => b[1] - a[1]));

async function rateAll() {
    const playAll = await inParallel(playRound);
    if (!playAll) return;

    const inMain = !hasSideDecks(rulesets[RULESET]);
    let ratings: Ratings = {};
    let amounts: Amounts = {};
    for (let round = 0; round < rounds; round++) {
        const drafted = round ? ratings : null;
        const entries = (await playAll(Array.from({ length: games }, (_, game) => ({ round, game, ratings: drafted, amounts })))).flat();
        console.log(`Round ${round + 1} of ${rounds}`);
        ratings = fromEntries(DECK_THEMES.flatMap(theme => getSideMixes(RULESET, theme).map(mix => {
            const side = getMixKey(mix);
            const mine = entries.filter(entry => entry.sides.includes(side));
            console.log(`${theme} (${side}): ${mine.length} decks won ${Math.round(getWinRate(mine) * 100)}% of their games`);
            // Some kinds of deck beat others whatever cards they hold, so each game counts by how it went for that pairing
            const usual = mapValues(groupBy(mine, getPairing), getWinRate);
            const rated = sortRatings(getThemePool(RULESET, theme, mix)
                .map(id => [id, Math.round(1000 * ((ratings[side]?.[id] ?? 0) + rateCard(id, mine, usual))) / 1000]));
            const ids = Object.keys(rated);
            console.log(`  best: ${ids.slice(0, 5).join(', ')}; worst: ${ids.slice(-5).join(', ')}`);
            return [side, rated];
        })));
        saveRatings(ratings);
        if (!inMain) continue;
        amounts = fromEntries(MIXES.map(themes => [getThemesKey(themes), rateAmounts(themes, entries, amounts[getThemesKey(themes)])]));
        for (const [key, rated] of Object.entries(amounts)) {
            const [best] = Object.entries(rated).sort((a, b) => b[1] - a[1]);
            console.log(`${key} decks do best with ${best[0]} free cards`);
        }
        saveAmounts(amounts);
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
        getSideMixes(RULESET, theme)
            // Side decks without ratings can't be drafted yet: they need a full run first
            .filter(mix => getMixKey(mix) in old && getThemePool(RULESET, theme, mix).includes(id))
            .map(mix => ({ id, theme, mix, side: getMixKey(mix) }))
    )));
    const missing = ids.filter(id => !pairs.some(pair => pair.id === id));
    if (missing.length) {
        const isCard = (id: string) => id in rulesets[RULESET].prints;
        for (const id of missing) console.error(isCard(id) ? `Bots never put ${id} in a deck` : `${RULESET} has no card with the id ${id}`);
        process.exitCode = 1;
        return;
    }

    const playAll = await inParallel(async ({ pair, game }: { pair: number; game: number }) => {
        const { id, theme, side } = pairs[pair];
        // Both decks of a pair meet the same opponent, with the same luck
        const seed = `card:${id}:${side}:${game >> 1}`;
        const kind: 'with' | 'without' = game % 2 ? 'without' : 'with';
        const rand = seedRandom(`${seed}:decks`);
        const against = draftDeck(RULESET, pickOne(MIXES, rand), DRAFT_NOISE, rand);
        const forced = { [RULESET]: { ...old, [side]: { ...old[side], [id]: kind === 'with' ? Infinity : -Infinity } } };
        let deck: DeckCards;
        do deck = draftDeck(RULESET, [theme], DRAFT_NOISE, rand, forced);
        while (getMixKey(getDeckFuel(RULESET, deck)) !== side);

        const seat: FightSide = (game >> 1) % 2 ? 'player' : 'opposing';
        const { winner } = await play(seat === 'player' ? { player: deck, opposing: against } : { player: against, opposing: deck }, seed);
        return winner && { pair, kind, cards: deck.main, won: winner === seat };
    });
    if (!playAll) return;

    const tallies: Record<'with' | 'without', Tally>[] = pairs.map(() => ({
        with: { games: 0, wins: 0, copies: 0, others: 0 },
        without: { games: 0, wins: 0, copies: 0, others: 0 },
    }));
    const results = await playAll(pairs.flatMap((_, pair) => Array.from({ length: NAMED_GAMES }, (__, game) => ({ pair, game }))));
    for (const result of results) {
        if (!result) continue;
        const { id, side } = pairs[result.pair];
        const tally = tallies[result.pair][result.kind];
        tally.games++;
        if (result.won) tally.wins++;
        for (const card of result.cards) {
            if (card === id) tally.copies++;
            else tally.others += old[side]?.[card] ?? 0;
        }
    }

    const ratings: Ratings = { ...old };
    for (const [i, { id, theme, mix, side }] of pairs.entries()) {
        const perGame = (kind: 'with' | 'without', key: keyof Tally) => tallies[i][kind][key] / tallies[i][kind].games;
        const copies = perGame('with', 'copies');
        // What the card adds is on top of the cards it takes the place of
        const gain = perGame('with', 'wins') - perGame('without', 'wins');
        const rating = Math.round(1000 * (gain + perGame('without', 'others') - perGame('with', 'others')) / copies) / 1000;
        const percent = (kind: 'with' | 'without') => `${(100 * perGame(kind, 'wins')).toFixed(1)}%`;
        console.log(`${id} in ${theme} decks (${side}): ${old[side]?.[id] ?? 'not rated'} -> ${rating}. Decks won ${percent('with')} of games with it, ${percent('without')} without`);
        ratings[side] = sortRatings(getThemePool(RULESET, theme, mix).map(card => [card, card === id ? rating : ratings[side]?.[card] ?? 0]));
    }
    saveRatings(ratings);
}

await (named.length ? rateNamed(named) : rateAll());
