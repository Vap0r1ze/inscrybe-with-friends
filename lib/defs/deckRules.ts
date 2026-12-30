import { DeckRules, hasSideDecks, isSideDeck } from '../engine/Card';
import { DeckCards } from '../engine/Deck';
import { RulesetId, isRulesetId, rulesets } from './prints';

export type DeckProblem = {
    type: 'ruleset' | 'side' | 'cards' | 'rares' | 'temples';
    message: string;
} | {
    /** A card that is banned or doesn't exist, or that the deck has too many copies of. */
    type: 'banned' | 'copies';
    printId: string;
    message: string;
};

/** With the ruleset's limits off, decks still need a card, and can't be so big that games get slow. */
const UNLIMITED: DeckRules = { minCards: 1, maxCards: 200, maxRares: Infinity, maxRareCopies: Infinity };

export function countRares(ruleset: string, cards: DeckCards) {
    if (!isRulesetId(ruleset)) return 0;
    const { prints } = rulesets[ruleset];
    return cards.main.filter(id => Object.hasOwn(prints, id) && prints[id].rare).length;
}

export function getTemples(ruleset: RulesetId, ids: readonly string[]) {
    const { prints } = rulesets[ruleset];
    return [...new Set(ids.flatMap(id => Object.hasOwn(prints, id) ? prints[id].scrybe ?? [] : []))];
}

/**
 * Everything that stops a deck from being played under its ruleset. Empty when the deck is valid.
 * `restricted` is off in games without deck restrictions, which skips the size and rare limits
 * and allows banned cards.
 */
export function getDeckProblems(ruleset: string, cards: DeckCards, restricted = true): DeckProblem[] {
    if (!isRulesetId(ruleset)) return [{ type: 'ruleset', message: 'This deck\'s ruleset doesn\'t exist anymore' }];

    const { name, prints, sideDecks, deckRules } = rulesets[ruleset];
    const { minCards, maxCards, maxRares, maxRareCopies, maxCopies = Infinity, maxTemples = Infinity } = restricted ? deckRules : UNLIMITED;
    const problems: DeckProblem[] = [];

    const missing = minCards - cards.main.length;
    if (missing > 0)
        problems.push({ type: 'cards', message: `Needs ${missing} more card${missing === 1 ? '' : 's'} (min ${minCards})` });
    if (cards.main.length > maxCards)
        problems.push({ type: 'cards', message: `Has ${cards.main.length} cards (max ${maxCards})` });

    const rares = countRares(ruleset, cards);
    if (rares > maxRares)
        problems.push({ type: 'rares', message: `Has ${rares} rare cards (max ${maxRares})` });

    const temples = getTemples(ruleset, cards.main);
    if (temples.length > maxTemples)
        problems.push({ type: 'temples', message: `Has cards from ${temples.length} temples (max ${maxTemples})` });

    const copies = new Map<string, number>();
    for (const id of cards.main) copies.set(id, (copies.get(id) ?? 0) + 1);
    for (const [printId, count] of copies) {
        const print = Object.hasOwn(prints, printId) ? prints[printId] : null;
        if (!print)
            problems.push({ type: 'banned', printId, message: 'An unknown card can\'t be in decks' });
        else if (print.banned && restricted)
            problems.push({ type: 'banned', printId, message: `${print.name} is banned` });
        else {
            const max = print.rare ? maxRareCopies : print.abundant ? Infinity : maxCopies;
            if (count > max) problems.push({ type: 'copies', printId, message: `Has ${count} copies of ${print.name} (max ${max})` });
        }
    }

    if (!hasSideDecks(rulesets[ruleset])) {
        if (cards.side.length) problems.push({ type: 'side', message: `${name} has no side decks` });
    } else if (!Object.values(sideDecks).some(sideDeck => isSideDeck(sideDeck, cards.side)))
        problems.push({ type: 'side', message: `Side deck isn't part of ${name}` });

    return problems;
}
