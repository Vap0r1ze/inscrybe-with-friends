import { useCallback, useMemo, useState } from 'react';
import { RULESET_IDS, RulesetId, isRulesetId, rulesets } from '@/lib/defs/prints';
import { getDeckProblems } from '@/lib/defs/deckRules';
import { findSideDeck, getDefaultSide, getSideDeckPrintIds, isSideDeck } from '@/lib/engine/Card';
import { DeckCards, MAX_DECKS } from '@/lib/engine/Deck';
import { useDeckSync } from './useDeckStore';

const emptyDeck = (ruleset: RulesetId): DeckCards => ({ main: [], side: getDefaultSide(rulesets[ruleset]) });

function pickNewName(taken: string[]) {
    let name = '';
    // TODO: add (x) counter for conflicts
    for (let i = 1; i < 100; i++) {
        name = `New Deck (${i})`;
        if (!taken.includes(name)) break;
    }
    return name;
}

export type DeckEditor = ReturnType<typeof useDeckEditor>;

export function useDeckEditor() {
    const { decks, saveDeck, deleteDeck, isDeleting, isSaving, errorSaving, clearSaveError, shareDeck, importDeck } = useDeckSync();
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [nameInput, setName] = useState('');
    const [ruleset, setRuleset] = useState<RulesetId>(RULESET_IDS[0]);
    const [deck, setDeck] = useState(() => emptyDeck(ruleset));

    const name = nameInput.trim();
    const saved = (selectedId && decks[selectedId]) || null;
    const isDirty = !!saved && (
        JSON.stringify(deck) !== JSON.stringify(saved.cards) || name !== saved.name || ruleset !== saved.ruleset
    );
    // Cards picked before the deck was first created count too
    const hasUnsavedWork = isDirty || (!saved && !!deck.main.length);
    const hasRoom = Object.keys(decks).length < MAX_DECKS;

    // Nothing to validate until a deck is selected
    const hasSaved = !!saved;
    const problems = useMemo(() => hasSaved ? getDeckProblems(ruleset, deck) : [], [hasSaved, ruleset, deck]);

    const sideDeck = findSideDeck(rulesets[ruleset], deck.side);

    const open = (id: string | null, next: { name: string, ruleset: RulesetId, cards: DeckCards }) => {
        setSelectedId(id);
        setRuleset(next.ruleset);
        setDeck(next.cards);
        setName(next.name);
    };

    const select = (id: string) => {
        // Picking the open deck again keeps its unsaved edits
        if (id === selectedId) return;
        if (!id) return setSelectedId(id);
        clearSaveError();
        const { name, ruleset: deckRuleset, cards } = decks[id];
        open(id, { name, cards, ruleset: isRulesetId(deckRuleset) ? deckRuleset : ruleset });
    };
    const changeRuleset = (id: string) => {
        if (id === ruleset || !isRulesetId(id)) return;
        clearSaveError();
        open(null, { name: '', ruleset: id, cards: emptyDeck(id) });
    };
    const pickSideDeck = (id: string) => {
        const sideDeck = rulesets[ruleset].sideDecks[id];
        // Picking the same one again keeps its mix of cards
        if (!isSideDeck(sideDeck, deck.side)) setSide(getSideDeckPrintIds(sideDeck));
    };

    const create = () => {
        const cards = saved ? emptyDeck(ruleset) : deck;
        const newName = (!saved && name) || pickNewName(Object.values(decks).map(deck => deck.name));
        open(null, { name: newName, ruleset, cards });
        saveDeck(undefined, { name: newName, ruleset, cards }).then((deck) => {
            setSelectedId(deck.id);
            setName(deck.name);
        }, () => { /* shown through errorSaving */ });
    };
    const save = () => {
        if (!saved) return;
        saveDeck(saved.id, { name, ruleset, cards: deck }).catch(() => { /* shown through errorSaving */ });
    };
    const remove = async () => {
        if (!saved) return;
        await deleteDeck(saved.id);
        open(null, { name: '', ruleset, cards: emptyDeck(ruleset) });
    };
    const share = () => {
        if (!saved) return;
        shareDeck.reset();
        if (!saved.shareCode) shareDeck.mutate({ id: saved.id });
    };
    const importCode = async (code: string) => {
        const imported = await importDeck.mutateAsync({ code });
        clearSaveError();
        open(imported.id, imported);
    };

    const addCard = useCallback((id: string) => setDeck(deck => ({ ...deck, main: [...deck.main, id] })), []);
    const removeCard = useCallback((idx: number) => setDeck(deck => ({ ...deck, main: deck.main.filter((_, i) => i !== idx) })), []);
    const clearCards = () => setDeck(deck => ({ ...deck, main: [] }));
    const setSide = (ids: string[]) => setDeck(deck => ({ ...deck, side: ids }));

    return {
        decks, deck, ruleset, saved, name, nameInput, selectedId, problems,
        sideDeck: { id: sideDeck?.[0], name: sideDeck?.[1].name ?? 'Custom', drafted: sideDeck && sideDeck[1].pool.length > 1 ? sideDeck[1] : null },
        isDirty, hasUnsavedWork, isSaving, isDeleting, errorSaving,
        canCreate: !isDirty && hasRoom,
        canImport: !hasUnsavedWork && hasRoom,
        select, setName, changeRuleset, pickSideDeck,
        create, save, remove, share, importCode,
        addCard, removeCard, clearCards, setSide,
        sharing: shareDeck,
        importing: importDeck,
    };
}
