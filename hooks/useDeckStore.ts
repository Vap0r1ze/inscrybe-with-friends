import { useMemo } from 'react';
import { RulesetId } from '@/lib/defs/prints';
import { DeckCards } from '@/lib/engine/Deck';
import { RouterOutputs, trpc } from '@/lib/trpc';

type QueriedDeck = RouterOutputs['decks']['getOwn'][number];

export type DeckSave = {
    name: string;
    ruleset: RulesetId;
    cards: DeckCards;
};
export function useDeckSync() {
    const utils = trpc.useUtils();
    const remoteDecks = trpc.decks.getOwn.useQuery();
    const remoteSaveDeck = trpc.decks.save.useMutation({
        // Runs on failure too, e.g. when the deck was deleted in another tab
        onSettled: () => remoteDecks.refetch(),
    });
    const remoteDeleteDeck = trpc.decks.delete.useMutation({
        onSuccess: async (_, { id }) => {
            // A list request already in flight could still include the deleted deck
            await utils.decks.getOwn.cancel();
            utils.decks.getOwn.setData(undefined, decks => decks?.filter(deck => deck.id !== id));
        },
        // Runs on failure too, e.g. when the deck was already deleted in another tab
        onSettled: () => { utils.decks.getOwn.invalidate(); },
    });

    const remoteShareDeck = trpc.decks.share.useMutation({
        onSuccess: ({ shareCode }, { id }) => {
            utils.decks.getOwn.setData(undefined, decks => decks?.map(deck => deck.id === id ? { ...deck, shareCode } : deck));
        },
    });
    const remoteImportDeck = trpc.decks.import.useMutation({
        onSettled: () => remoteDecks.refetch(),
    });

    // The query is the only source, so decks that are gone from the server are gone here too
    const decks = useMemo(() => {
        const decks: Record<string, QueriedDeck> = {};
        for (const deck of remoteDecks.data ?? []) decks[deck.id] = deck;
        return decks;
    }, [remoteDecks.data]);

    // Mutations
    function saveDeck(id: string | undefined, deckSave: DeckSave) {
        return remoteSaveDeck.mutateAsync({ id, ...deckSave });
    }
    function deleteDeck(id: string) {
        return remoteDeleteDeck.mutateAsync({ id });
    }

    return {
        decks,
        isLoading: remoteDecks.isLoading,
        isSaving: remoteSaveDeck.isPending,
        isDeleting: remoteDeleteDeck.isPending,
        errorSaving: remoteSaveDeck.error,
        clearSaveError: remoteSaveDeck.reset,
        saveDeck,
        deleteDeck,
        shareDeck: remoteShareDeck,
        importDeck: remoteImportDeck,
    };
}
