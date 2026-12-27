import { RulesetId, rulesets } from '../defs/prints';
import type { Sigil } from '../defs/sigils';
import { initCardFromPrint } from '../engine/Card';
import { DeckCards } from '../engine/Deck';
import { getMoxes } from '../engine/field';
import cardRatings from './card-ratings.json';
import { Rand, pickOne } from './guess';

/** The kinds of deck a bot can play. */
export const DECK_THEMES = ['blood', 'bone', 'energy', 'mox'] as const;
export type DeckTheme = typeof DECK_THEMES[number];

/**
 * The side decks each theme can use, by the cards they mix. Which one a deck has also decides what goes in the rest of
 * it.
 */
export const THEME_SIDE_MIXES: Record<DeckTheme, readonly (readonly string[])[]> = {
    blood: [['squirrel']],
    bone: [['skeleton']],
    energy: [['emptyVessel']],
    mox: [['moxG'], ['moxO'], ['moxB'], ['moxG', 'moxO'], ['moxG', 'moxB'], ['moxO', 'moxB'], ['moxG', 'moxO', 'moxB']],
};
/** The name card ratings know a side deck by, e.g. "moxG+moxO". Takes its cards, repeats or not, in the pool's order. */
export const getMixKey = (sideCards: readonly string[]) => [...new Set(sideCards)].join('+');

/** What else a card needs to be any use, beyond paying its cost. Decks without it leave the card out. */
const NEEDS: Partial<Record<Sigil, DeckTheme>> = {
    gemDependant: 'mox',
    buffGems: 'mox',
    gemsDraw: 'mox',
    activatedStatsUp: 'bone',
    activatedDrawSkeleton: 'bone',
    twoSacs: 'blood',
    threeSacs: 'blood',
    manyLives: 'blood',
};

/**
 * Cards a deck of this theme can hold: those that share its kind of cost, and the free ones it can use. Mox decks
 * only get cards that their side deck's gems pay for in full, along with anything that gives more gems.
 */
export function getThemePool(ruleset: RulesetId, theme: DeckTheme, mix: readonly string[]): string[] {
    const { prints } = rulesets[ruleset];
    const gemsOf = (...ids: string[]) => getMoxes(ids.map(id => initCardFromPrint(prints, id)));
    const sideGems = gemsOf(...mix);
    // Any card that dies leaves a bone. Blood and mox decks lose plenty of cheap ones, unlike energy decks
    const has = (need: DeckTheme) => need === theme || need === 'bone' && theme !== 'energy';
    return Object.keys(prints).filter(id => {
        const { banned, cost, power, sigils = [] } = prints[id];
        if (banned) return false;
        if (gemsOf(id)) return theme === 'mox';
        if (cost?.type === 'mox') return theme === 'mox' && (cost.needs & ~sideGems) === 0;
        if (cost && cost.type !== theme) return false;
        // Free cards that do nothing are only there to be sacrificed
        if (!cost && !power && !sigils.length) return theme === 'blood';
        return sigils.every(sigil => !NEEDS[sigil] || has(NEEDS[sigil]));
    });
}

/** The least copies of a gem a mixed side deck has, so it turns up often enough to pay for anything. */
const MIN_GEMS = 2;

/** A full side deck of these cards. Gems are shared out by how many cards in the main deck need each. */
function buildSide(ruleset: RulesetId, mix: readonly string[], main: string[]): string[] {
    const { prints, sideDecks } = rulesets[ruleset];
    const sideDeck = Object.values(sideDecks).find(({ pool }) => mix.every(id => pool.includes(id)));
    if (!sideDeck) throw new Error(`${ruleset} has no side deck of ${mix.join(' and ')}`);

    const gems = mix.map(id => getMoxes([initCardFromPrint(prints, id)]));
    const needed = gems.map(gem => main.filter(id => {
        const { cost } = prints[id];
        return cost?.type === 'mox' && cost.needs & gem;
    }).length);
    const copies = Array<number>(mix.length).fill(mix.length > 1 ? MIN_GEMS : 0);
    for (let left = sideDeck.size - copies.length * copies[0]; left > 0; left--) {
        // The gem that has the most cards waiting on each copy
        const share = copies.map((count, i) => (needed[i] + 0.01) / (count + 1));
        copies[share.indexOf(Math.max(...share))]++;
    }
    return mix.flatMap((id, i) => Array<string>(copies[i]).fill(id));
}

/** Fills a deck with the cards `next` offers, skipping ones that would break the ruleset's limits. */
function buildDeck(ruleset: RulesetId, mix: readonly string[], next: () => string): DeckCards {
    const { prints, deckRules } = rulesets[ruleset];
    const main: string[] = [];
    let rares = 0;
    while (main.length < deckRules.minCards) {
        const id = next();
        if (prints[id].rare) {
            if (rares >= deckRules.maxRares || main.filter(other => other === id).length >= deckRules.maxRareCopies) continue;
            rares++;
        }
        main.push(id);
    }
    return { main, side: buildSide(ruleset, mix, main) };
}

/** Which theme's side deck a mixed deck uses. Mox and blood cards can't be paid for without theirs. */
const SIDE_ORDER: readonly DeckTheme[] = ['mox', 'blood', 'bone', 'energy'];

/** Picks each theme's side deck, and which of them the deck gets. `rated` limits it to side decks with card ratings. */
function pickMixes(themes: readonly DeckTheme[], rand: Rand, rated?: Record<string, unknown>) {
    const main = SIDE_ORDER.find(theme => themes.includes(theme));
    if (!main) throw new Error('A deck needs at least one theme');
    const mixes = themes.map(theme => {
        const options = THEME_SIDE_MIXES[theme].filter(mix => !rated || getMixKey(mix) in rated);
        if (!options.length) throw new Error(`No card ratings for ${theme} decks. Run pnpm bots:train`);
        return { theme, mix: pickOne(options, rand) };
    });
    return { mixes, deckMix: mixes.find(({ theme }) => theme === main)!.mix };
}

/** A legal deck of random cards that fit these themes, with about as many from each. */
export function randomDeck(ruleset: RulesetId, themes: readonly DeckTheme[], rand: Rand): DeckCards {
    const { mixes, deckMix } = pickMixes(themes, rand);
    const pools = mixes.map(({ theme, mix }) => getThemePool(ruleset, theme, mix));
    return buildDeck(ruleset, deckMix, () => pickOne(pickOne(pools, rand), rand));
}

/**
 * How much more often decks win for each copy of a card, e.g. 0.05 for 5% more games, by the deck's side deck
 * (see `getMixKey`). Made by `pnpm bots:train`.
 */
export type CardRatings = Partial<Record<RulesetId, Record<string, Record<string, number>>>>;
const savedRatings: CardRatings = cardRatings;

/** Copies of one common card in a drafted deck. Mox decks have few cards to choose from, so they repeat the good ones. */
const DRAFT_COPIES: Record<DeckTheme, number> = { blood: 2, bone: 2, energy: 2, mox: 4 };

/**
 * A legal deck of the best rated cards for these themes, taking turns between them so each gets its share. `noise`
 * shifts each card's rating at random by about that much, so drafts differ: 0 always gives the same deck, apart from
 * the gem colors of a mox deck.
 */
export function draftDeck(ruleset: RulesetId, themes: readonly DeckTheme[], noise: number, rand: Rand, ratings = savedRatings): DeckCards {
    const allRated = ratings[ruleset] ?? {};
    const { mixes, deckMix } = pickMixes(themes, rand, allRated);
    const ranked = mixes.map(({ theme, mix }) => {
        const rated = allRated[getMixKey(mix)];
        return getThemePool(ruleset, theme, mix)
            .map(id => ({ id, rating: (rated[id] ?? 0) + noise * (2 * rand() - 1) }))
            .sort((a, b) => b.rating - a.rating)
            .flatMap(({ id }) => Array<string>(DRAFT_COPIES[theme]).fill(id));
    });
    // Free cards fit every theme, but don't get more copies for it
    const maxCopies = Math.max(...themes.map(theme => DRAFT_COPIES[theme]));
    const copies: Record<string, number> = {};
    // Takes turns between the themes
    const longest = Math.max(...ranked.map(list => list.length));
    const offers = Array.from({ length: longest }, (_, i) => ranked.map(list => list[i])).flat().filter((id): id is string => {
        if (!id) return false;
        copies[id] = (copies[id] ?? 0) + 1;
        return copies[id] <= maxCopies;
    });
    return buildDeck(ruleset, deckMix, () => {
        const id = offers.shift();
        if (!id) throw new Error(`${ruleset} has too few cards for a ${themes.join(' and ')} deck`);
        return id;
    });
}

/** The first bot's deck, made by hand: cheap creatures early, then hard hitters once its energy has grown. */
export const STARTER_DECK: DeckCards = {
    main: [
        'automaton', 'automaton',
        'minecart', 'minecart',
        'plasmaJimmy',
        'conduitPower', 'conduitPower',
        'leapingBot', 'leapingBot', 'leapingBot',
        'insectodrone', 'insectodrone', 'insectodrone',
        'gamblobot', 'gamblobot',
        'curveHopper',
        'thickBot',
        'bolthound', 'bolthound',
        'steambot',
    ],
    side: Array(10).fill('emptyVessel'),
};
