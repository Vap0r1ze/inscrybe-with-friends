import { getDeckProblems } from '@/lib/defs/deckRules';
import { trpc } from '@/lib/trpc';
import { useMemo, useState } from 'react';

/**
 * Your decks for starting a game, and which one is picked: the one you clicked, else the deck
 * you last played with, else your first. Valid decks are preferred over ones that can't be played.
 * Pass a ruleset to only offer decks built for it, and lastDeckId to prefer that deck over the last one played.
 * `restricted` is off for games without deck restrictions.
 */
export function useDeckPick(ruleset?: string, lastDeckId?: string | null, restricted = true) {
    const queryOpts = { refetchOnWindowFocus: false } as const;
    const decks = trpc.decks.getOwn.useQuery(void 0, queryOpts);
    const home = trpc.challenges.home.useQuery(void 0, queryOpts);
    const [pickedId, setPickedId] = useState<string | null>(null);

    const list = useMemo(() => (decks.data ?? [])
        .filter(deck => ruleset == null || deck.ruleset === ruleset)
        .map(deck => ({ ...deck, problems: getDeckProblems(deck.ruleset, deck.cards, restricted) })), [decks.data, ruleset, restricted]);
    const playable = list.filter(deck => !deck.problems.length);
    const candidates = playable.length ? playable : list;
    const deckId = pickedId
        ?? candidates.find(d => d.id === (lastDeckId ?? home.data?.lastDeckId))?.id
        ?? candidates[0]?.id
        ?? null;
    const problems = list.find(deck => deck.id === deckId)?.problems ?? [];

    return { decks: list, deckId, problems, pick: setPickedId, isLoading: decks.isLoading, isFetched: decks.isFetched };
}
