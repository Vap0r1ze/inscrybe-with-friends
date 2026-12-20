import styles from './edit-decks.module.css';
import { RULESET_IDS, RulesetId, isRulesetId, rulesets } from '@/lib/defs/prints';
import { entries } from '@/lib/utils';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import { Asset } from '@/components/sprites/Asset';
import { isCardsDirty, useDeckSync } from '@/hooks/useDeckStore';
import { PrintList } from '@/components/ui/PrintList';
import { AssetButton } from '@/components/inputs/AssetButton';
import { Select } from '@/components/inputs/Select';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/inputs/Button';
import { getSideDeckPrintIds } from '@/lib/engine/Card';
import { Box } from '@/components/ui/Box';
import { DeckCards } from '@/lib/engine/Deck';

function useDeck(init: DeckCards) {
    const [deck, setDeck] = useState(init);
    const addCard = (id: string) => setDeck(deck => ({ ...deck, main: [...deck.main, id] }));
    const removeCard = (idx: number) => setDeck(deck => ({ ...deck, main: deck.main.filter((_, i) => i !== idx) }));
    const setSide = (ids: string[]) => setDeck(deck => ({ ...deck, side: ids }));
    return [deck, { addCard, removeCard, setSide, setDeck }] as const;
}

// On phones the editor shows one of these at a time, picked from the tab bar
type MobileTab = 'deck' | 'cards';

export default function EditDecks() {
    const [mobileTab, setMobileTab] = useState<MobileTab>('deck');
    const [addedPrintId, setAddedPrintId] = useState<string | null>(null);
    const addedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
    const [selectedDeckId, setSelectedDeckId] = useState<string | null>(null);
    const [deckNameInput, setDeckName] = useState('');
    const [selectedRuleset, setSelectedRuleset] = useState<RulesetId>(RULESET_IDS[0]);
    // TODO: unpair side-decks from rulesets, (add 'custom' option for when side deck isnt part of ruleset)
    const [defaultSideDeckId, defaultSideDeck] = Object.entries(rulesets[selectedRuleset].sideDecks)[0];
    const [selectedSideDeck, setSelectedSideDeck] = useState(defaultSideDeckId);
    const [deck, { addCard, removeCard, setSide, setDeck }] = useDeck({
        main: [],
        side: getSideDeckPrintIds(defaultSideDeck),
    });
    const {
        decks,
        saveDeck,
        deleteDeck,
        isLoading,
        isDeleting,
        isSaving,
        errorSaving,
    } = useDeckSync();

    const deckName = deckNameInput.trim();
    const hasDeckSelected = !!(selectedDeckId && decks[selectedDeckId]);

    let isDirty = false;
    if (hasDeckSelected) {
        isDirty ||= isCardsDirty(selectedDeckId, deck);
        isDirty ||= deckName !== decks[selectedDeckId].name;
        isDirty ||= selectedRuleset !== decks[selectedDeckId].ruleset;
    }

    const canMakeNew = !isDirty;

    useEffect(() => {
        function onBeforeUnload(event: BeforeUnloadEvent) {
            if (isDirty) event.preventDefault();
        }
        window.addEventListener('beforeunload', onBeforeUnload);
        return () => window.removeEventListener('beforeunload', onBeforeUnload);
    }, [isDirty]);

    /* eslint-disable react-hooks/exhaustive-deps */
    useEffect(() => {
        if (!hasDeckSelected) return;

        decks[selectedDeckId].local = deck;
    }, [decks, deck, selectedDeckId]);
    /* eslint-enable react-hooks/exhaustive-deps */

    const onSelectDeck = (id: string) => {
        setSelectedDeckId(id);
        if (!id) return;
        setDeck(decks[id].local);
        setDeckName(decks[id].name);
    };
    const onDeckNameChange = (name: string) => {
        setDeckName(name);
    };

    const onCreateDeck = () => {
        let deckToCreate = deck;
        let deckNameToCreate = deckName;
        if (hasDeckSelected) {
            const defaultSideDeck = Object.keys(rulesets[selectedRuleset].sideDecks)[0];
            deckToCreate = { main: [], side: getSideDeckPrintIds(rulesets[selectedRuleset].sideDecks[defaultSideDeck]) };
            setDeck(deckToCreate);
            setSelectedSideDeck(defaultSideDeck);
            setSelectedDeckId(null);
            deckNameToCreate = '';
        }

        // TODO: add (x) counter for conflicts
        if (!deckNameToCreate) {
            for (let i = 1; i < 100; i++) {
                deckNameToCreate = `New Deck (${i})`;
                if (!Object.values(decks).some(deck => deck.name === deckNameToCreate)) break;
            }
        };
        setDeckName(deckNameToCreate);

        saveDeck(undefined, {
            name: deckNameToCreate,
            ruleset: selectedRuleset,
            cards: deckToCreate,
        }).then((deck) => {
            setSelectedDeckId(deck.id);
            setDeckName(deck.name);
        });
    };
    const onSaveDeck = () => {
        if (!hasDeckSelected) return;
        saveDeck(selectedDeckId, {
            name: deckName,
            ruleset: selectedRuleset,
            cards: deck,
        });
    };
    const onDeleteDeck = (id: string) => {
        if (id === selectedDeckId) {
            setDeck({ main: [], side: getSideDeckPrintIds(defaultSideDeck) });
            setSelectedDeckId(null);
            setDeckName('');
        }
        deleteDeck(id);
    };
    const onChangeRuleset = (id: string) => {
        if (id === selectedRuleset || !isRulesetId(id)) return;
        const defaultSideDeck = Object.keys(rulesets[id].sideDecks)[0];
        setSelectedRuleset(id);
        setSelectedSideDeck(defaultSideDeck);
        setDeck({ main: [], side: getSideDeckPrintIds(rulesets[id].sideDecks[defaultSideDeck]) });
        setDeckName('');
        setSelectedDeckId(null);
    };

    /* eslint-disable react-hooks/exhaustive-deps */
    const onSideDeckSelect = useCallback((id: string) => {
        setSelectedSideDeck(id);
        setSide(getSideDeckPrintIds(rulesets[selectedRuleset].sideDecks[id]));
    }, []);
    const onPrintSelect = useCallback((id: string) => {
        addCard(id);
        setAddedPrintId(id);
        clearTimeout(addedTimer.current);
        addedTimer.current = setTimeout(() => setAddedPrintId(null), 1500);
    }, []);
    const onDeckPrintSelect = useCallback((id: string, idx: number) => removeCard(idx), []);
    const onClearDeck = useCallback(() => setDeck(deck => ({ ...deck, main: [] })), []);
    /* eslint-enable react-hooks/exhaustive-deps */

    useEffect(() => () => clearTimeout(addedTimer.current), []);

    const printCounts = useMemo(() => {
        const counts: Partial<Record<string, number>> = {};
        for (const id of deck.main) counts[id] = (counts[id] ?? 0) + 1;
        return counts;
    }, [deck.main]);
    const addedPrint = addedPrintId ? rulesets[selectedRuleset].prints[addedPrintId] : null;

    const sideEntries = entries(rulesets[selectedRuleset].sideDecks);
    const deckEntries = entries(decks).sort(([, { name: a }], [, { name: b }]) => a.localeCompare(b));

    // TODO: figure out how to prevent deck select from flickering on create/rename

    return (
        <div className={classNames(styles.editor, {
            [styles.deckTab]: mobileTab === 'deck',
            [styles.cardsTab]: mobileTab === 'cards',
        })}>
            <Box className={styles.controls}>
                <div className={styles.controlsRow}>
                    <Select
                        className={styles.select}
                        options={entries(rulesets).map(([id, ruleset]) => [id, ruleset.name])}
                        value={selectedRuleset}
                        placeholder="Select Ruleset"
                        onSelect={id => onChangeRuleset(id)}
                    />
                    <Select
                        className={styles.select}
                        options={deckEntries.map(([, { id, name }]) => [id, name])}
                        disabled={!deckEntries.length}
                        value={selectedDeckId}
                        content={deckNameInput}
                        placeholder="Select a Deck"
                        editable
                        onSelect={id => onSelectDeck(id)}
                        onEdit={name => onDeckNameChange(name)}
                    />
                    <div className={styles.wideOnly} style={{ flex: 1 }} />
                    <Button className={styles.wideOnly} onClick={onClearDeck}>
                        <Text size={12}>Clear Deck</Text>
                    </Button>
                </div>
                <div className={styles.controlsRow}>
                    <div className={styles.actions}>
                        <AssetButton path="/assets/plus.png" title="Create New Deck" disabled={!canMakeNew} onClick={() => onCreateDeck()} />
                        <AssetButton path="/assets/disk.png" title="Save Deck" disabled={!isDirty || isSaving} onClick={() => onSaveDeck()} />
                        <AssetButton path="/assets/trash.png" title="Delete Deck" disabled={!hasDeckSelected || isDeleting} onClick={() => onDeleteDeck(selectedDeckId!)} />
                        <AssetButton
                            // disabled={!isDirty || isSaving}
                            disabled
                            path={`/assets/${!isDirty ? 'cloudgreen' : errorSaving ? 'cloudred' : 'cloud'}.png`}
                            title={!isDirty ? 'Synced' : errorSaving ? 'Error while saving deck' : 'Syncing'}
                            onClick={() => onSaveDeck()}
                        />
                    </div>
                    <div style={{ flex:1 }} />
                    <Text size={14} className={styles.wideOnly}>{`${deck.main.length}`} card{deck.main.length === 1 ? '' : 's'}</Text>
                    <Button className={classNames(styles.narrowOnly, styles.clear)} onClick={onClearDeck}>
                        <Text size={12}>Clear</Text>
                    </Button>
                </div>
            </Box>
            <div className={styles.deck}>
                {!deck.main.length && <div className={styles.emptyDeck}>
                    <Text size={14} className={styles.wideOnly}>No cards in your deck, add them by selecting them on the right</Text>
                    <Text size={14} className={styles.narrowOnly}>No cards in your deck yet</Text>
                    <Button className={classNames(styles.narrowOnly, styles.emptyAdd)} onClick={() => setMobileTab('cards')}>
                        <Text size={12}>Add Cards</Text>
                    </Button>
                </div>}
                <PrintList editable prints={deck.main} onSelect={onDeckPrintSelect} ruleset={selectedRuleset} />
            </div>
            <Box className={styles.sideDeck}>
                <div className={styles.sideDeckPrints}>
                    <PrintList stacked prints={deck.side} ruleset={selectedRuleset} />
                </div>
                <div className={styles.sideDeckSelector}>
                    <Text size={14}>Side Deck:</Text>
                    <Select
                        options={sideEntries.map(([id, sideDeck]) => [id, sideDeck.name])}
                        value={selectedSideDeck}
                        onSelect={onSideDeckSelect}
                    />
                </div>
            </Box>
            <div className={styles.prints}>
                <div className={classNames(styles.narrowOnly, styles.printsHint)}>
                    <Text size={10}>Tap a card to add it</Text>
                </div>
                <PrintList editable showNames counts={printCounts} onSelect={onPrintSelect} ruleset={selectedRuleset} />
            </div>
            {addedPrint && <div className={styles.added} role="status">
                <Text size={10}>Added {addedPrint.name}</Text>
            </div>}
            <div className={styles.tabs} role="tablist">
                <Button
                    className={classNames(styles.tab, { [styles.activeTab]: mobileTab === 'deck' })}
                    onClick={() => setMobileTab('deck')}
                >
                    <Text size={11}>Deck</Text>
                    <span className={styles.tabCount}><Text size={10}>{deck.main.length}</Text></span>
                </Button>
                <Button
                    className={classNames(styles.tab, { [styles.activeTab]: mobileTab === 'cards' })}
                    onClick={() => setMobileTab('cards')}
                >
                    <Asset path="/assets/plus.png" />
                    <Text size={11}>Add Cards</Text>
                </Button>
            </div>
        </div>
    );
}
