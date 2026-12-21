import { trpc } from '@/lib/trpc';
import { useState } from 'react';

/**
 * Your decks for starting a game, and which one is picked: the one you clicked, else the deck
 * you last played with, else your first. Pass a ruleset to only offer decks built for it.
 */
export function useDeckPick(ruleset?: string) {
    const queryOpts = { refetchOnWindowFocus: false } as const;
    const decks = trpc.decks.getOwn.useQuery(void 0, queryOpts);
    const home = trpc.challenges.home.useQuery(void 0, queryOpts);
    const [pickedId, setPickedId] = useState<string | null>(null);

    const list = (decks.data ?? []).filter(deck => ruleset == null || deck.ruleset === ruleset);
    const deckId = pickedId
        ?? list.find(d => d.id === home.data?.lastDeckId)?.id
        ?? list[0]?.id
        ?? null;

    return { decks: list, deckId, pick: setPickedId, isLoading: decks.isLoading, isFetched: decks.isFetched };
}
