import { RulesetId, rulesets } from '../defs/prints';
import type { Sigil } from '../defs/sigils';
import { getSideDeckPrintIds, initCardFromPrint } from '../engine/Card';
import { DeckCards } from '../engine/Deck';
import { getMoxes } from '../engine/field';
import cardRatings from './card-ratings.json';
import { Rand, pickOne } from './guess';

/** The kinds of deck a bot can play. */
export const DECK_THEMES = ['blood', 'bone', 'energy', 'mox'] as const;
export type DeckTheme = typeof DECK_THEMES[number];

/** The side deck cards each theme can use. Which one a deck has also decides what goes in the rest of it. */
export const THEME_SIDE_CARDS: Record<DeckTheme, readonly string[]> = {
    blood: ['squirrel'],
    bone: ['skeleton'],
    energy: ['emptyVessel'],
    mox: ['moxG', 'moxO', 'moxB'],
};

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
 * only get cards that their side deck's gem pays for in full, along with anything that gives more gems.
 */
export function getThemePool(ruleset: RulesetId, theme: DeckTheme, sideCard: string): string[] {
    const { prints } = rulesets[ruleset];
    const gemsOf = (id: string) => getMoxes([initCardFromPrint(prints, id)]);
    // Any card that dies leaves a bone. Blood and mox decks lose plenty of cheap ones, unlike energy decks
    const has = (need: DeckTheme) => need === theme || need === 'bone' && theme !== 'energy';
    return Object.keys(prints).filter(id => {
        const { banned, cost, power, sigils = [] } = prints[id];
        if (banned) return false;
        if (gemsOf(id)) return theme === 'mox';
        if (cost?.type === 'mox') return theme === 'mox' && (cost.needs & ~gemsOf(sideCard)) === 0;
        if (cost && cost.type !== theme) return false;
        // Free cards that do nothing are only there to be sacrificed
        if (!cost && !power && !sigils.length) return theme === 'blood';
        return sigils.every(sigil => !NEEDS[sigil] || has(NEEDS[sigil]));
    });
}

/** Fills a deck with the cards `next` offers, skipping ones that would break the ruleset's limits. */
function buildDeck(ruleset: RulesetId, sideCard: string, next: () => string): DeckCards {
    const { prints, sideDecks, deckRules } = rulesets[ruleset];
    const side = Object.values(sideDecks).map(getSideDeckPrintIds).find(ids => ids[0] === sideCard);
    if (!side) throw new Error(`${ruleset} has no side deck of ${sideCard}`);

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
    return { main, side };
}

/** Which theme's side deck a mixed deck uses. Mox and blood cards can't be paid for without theirs. */
const SIDE_ORDER: readonly DeckTheme[] = ['mox', 'blood', 'bone', 'energy'];

/** Picks each theme's side card, and which of them the deck gets. */
function pickSideCards(themes: readonly DeckTheme[], rand: Rand) {
    const main = SIDE_ORDER.find(theme => themes.includes(theme));
    if (!main) throw new Error('A deck needs at least one theme');
    const sideCards = themes.map(theme => ({ theme, sideCard: pickOne(THEME_SIDE_CARDS[theme], rand) }));
    return { sideCards, deckSideCard: sideCards.find(({ theme }) => theme === main)!.sideCard };
}

/** A legal deck of random cards that fit these themes, with about as many from each. */
export function randomDeck(ruleset: RulesetId, themes: readonly DeckTheme[], rand: Rand): DeckCards {
    const { sideCards, deckSideCard } = pickSideCards(themes, rand);
    const pools = sideCards.map(({ theme, sideCard }) => getThemePool(ruleset, theme, sideCard));
    return buildDeck(ruleset, deckSideCard, () => pickOne(pickOne(pools, rand), rand));
}

/**
 * How much more often decks win for each copy of a card, e.g. 0.05 for 5% more games, by the deck's side card. Made by
 * `pnpm bots:train`.
 */
export type CardRatings = Partial<Record<RulesetId, Record<string, Record<string, number>>>>;
const savedRatings: CardRatings = cardRatings;

/** Copies of one common card in a drafted deck. Mox decks have few cards to choose from, so they repeat the good ones. */
const DRAFT_COPIES: Record<DeckTheme, number> = { blood: 2, bone: 2, energy: 2, mox: 4 };

/**
 * A legal deck of the best rated cards for these themes, taking turns between them so each gets its share. `noise`
 * shifts each card's rating at random by about that much, so drafts differ: 0 always gives the same deck, apart from
 * the gem color of a mox deck.
 */
export function draftDeck(ruleset: RulesetId, themes: readonly DeckTheme[], noise: number, rand: Rand, ratings = savedRatings): DeckCards {
    const { sideCards, deckSideCard } = pickSideCards(themes, rand);
    const ranked = sideCards.map(({ theme, sideCard }) => {
        const rated = ratings[ruleset]?.[sideCard];
        if (!rated) throw new Error(`No card ratings for ${ruleset}. Run pnpm bots:train`);
        return getThemePool(ruleset, theme, sideCard)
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
    return buildDeck(ruleset, deckSideCard, () => {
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
