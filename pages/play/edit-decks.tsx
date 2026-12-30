import styles from './edit-decks.module.css';
import { useRulebookRuleset } from '@/hooks/useRulebook';
import { RULESET_IDS, RulesetId, isRulesetId, rulesets } from '@/lib/defs/prints';
import { DeckProblem, countRares, getDeckProblems, getTemples } from '@/lib/defs/deckRules';
import { hasTemples } from '@/lib/defs/temples';
import { entries } from '@/lib/utils';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import { CardSprite } from '@/components/sprites/CardSprite';
import { rangeSheet } from '@/components/inputs/Range';
import { Sprite } from '@/components/sprites/Sprite';
import { Spritesheets } from '@/lib/spritesheets';
import { useDeckSync } from '@/hooks/useDeckStore';
import { useLeaveGuard } from '@/hooks/useLeaveGuard';
import { useMusic } from '@/hooks/useMusic';
import { PrintList } from '@/components/ui/PrintList';
import { TempleSections } from '@/components/play/TempleSections';
import { CardSelection } from '@/components/client/animations/CardSelection';
import { useCardScrub } from '@/hooks/useCardScrub';
import { Select } from '@/components/inputs/Select';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/inputs/Button';
import { CardOrPrint, SideDeck, getDefaultSide, getSideDeckPrintIds, isSideDeck, sortSideDeck } from '@/lib/engine/Card';
import { Box } from '@/components/ui/Box';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { Modal } from '@/components/ui/Modal';
import { ImportDeckModal, ShareDeckModal } from '@/components/play/DeckCodeModals';
import { DeckCards, MAX_DECKS } from '@/lib/engine/Deck';

function useDeck(init: DeckCards) {
    const [deck, setDeck] = useState(init);
    const addCard = (id: string) => setDeck(deck => ({ ...deck, main: [...deck.main, id] }));
    const removeCard = (idx: number) => setDeck(deck => ({ ...deck, main: deck.main.filter((_, i) => i !== idx) }));
    const setSide = (ids: string[]) => setDeck(deck => ({ ...deck, side: ids }));
    return [deck, { addCard, removeCard, setSide, setDeck }] as const;
}

// Codes the server uses for save problems the player can act on
const SAVE_ERROR_CODES = ['FORBIDDEN', 'NOT_FOUND', 'CONFLICT'];

// On phones the editor shows one of these at a time, picked from the tab bar
type MobileTab = 'deck' | 'cards';

const NO_IDS: string[] = [];

export default function EditDecks() {
    useMusic('muffled');
    const [mobileTab, setMobileTab] = useState<MobileTab>('deck');
    const [addedPrintId, setAddedPrintId] = useState<string | null>(null);
    const addedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
    const [selectedDeckId, setSelectedDeckId] = useState<string | null>(null);
    const [confirmingDelete, setConfirmingDelete] = useState(false);
    const [deleteFailed, setDeleteFailed] = useState(false);
    const [deckNameInput, setDeckName] = useState('');
    const [selectedRuleset, setSelectedRuleset] = useState<RulesetId>(RULESET_IDS[0]);
    useRulebookRuleset(selectedRuleset);
    const [menuOpen, setMenuOpen] = useState(false);
    const [previewingSide, setPreviewingSide] = useState(false);
    const [sharing, setSharing] = useState(false);
    const [importing, setImporting] = useState(false);
    const [showBanned, setShowBanned] = useState(false);
    const [deck, { addCard, removeCard, setSide, setDeck }] = useDeck({
        main: [],
        side: getDefaultSide(rulesets[selectedRuleset]),
    });
    const {
        decks,
        saveDeck,
        deleteDeck,
        isLoading,
        isDeleting,
        isSaving,
        errorSaving,
        clearSaveError,
        shareDeck,
        importDeck,
    } = useDeckSync();

    const deckName = deckNameInput.trim();
    const hasDeckSelected = !!(selectedDeckId && decks[selectedDeckId]);

    const savedCount = hasDeckSelected ? decks[selectedDeckId].cards.main.length : 0;

    let isDirty = false;
    if (hasDeckSelected) {
        isDirty ||= JSON.stringify(deck) !== JSON.stringify(decks[selectedDeckId].cards);
        isDirty ||= deckName !== decks[selectedDeckId].name;
        isDirty ||= selectedRuleset !== decks[selectedDeckId].ruleset;
    }

    const canMakeNew = !isDirty && Object.keys(decks).length < MAX_DECKS;

    // Cards picked before the deck was first created count too
    const hasUnsavedWork = isDirty || (!hasDeckSelected && !!deck.main.length);
    const canImport = !hasUnsavedWork && Object.keys(decks).length < MAX_DECKS;
    const leaveGuard = useLeaveGuard(hasUnsavedWork);

    // Escape closes the side deck preview first, then the menu under it
    useEffect(() => {
        if (!menuOpen || previewingSide) return;
        function onKeyDown(event: KeyboardEvent) {
            if (event.key === 'Escape') setMenuOpen(false);
        }
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [menuOpen, previewingSide]);

    const onSelectDeck = (id: string) => {
        // Picking the open deck again keeps its unsaved edits
        if (id === selectedDeckId) return;
        setSelectedDeckId(id);
        if (!id) return;
        clearSaveError();
        const { ruleset } = decks[id];
        if (isRulesetId(ruleset)) setSelectedRuleset(ruleset);
        setDeck(decks[id].cards);
        setDeckName(decks[id].name);
    };
    const onDeckNameChange = (name: string) => {
        setDeckName(name);
    };

    const onCreateDeck = () => {
        let deckToCreate = deck;
        let deckNameToCreate = deckName;
        if (hasDeckSelected) {
            deckToCreate = { main: [], side: getDefaultSide(rulesets[selectedRuleset]) };
            setDeck(deckToCreate);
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
        }, () => { /* shown through errorSaving */ });
    };
    const onSaveDeck = () => {
        if (!hasDeckSelected) return;
        saveDeck(selectedDeckId, {
            name: deckName,
            ruleset: selectedRuleset,
            cards: deck,
        }).catch(() => { /* shown through errorSaving */ });
    };
    const onShareDeck = () => {
        if (!hasDeckSelected) return;
        setMenuOpen(false);
        setSharing(true);
        shareDeck.reset();
        if (!decks[selectedDeckId].shareCode) shareDeck.mutate({ id: selectedDeckId });
    };
    const onCloseShare = useCallback(() => setSharing(false), []);
    const onOpenImport = () => {
        setMenuOpen(false);
        importDeck.reset();
        setImporting(true);
    };
    const onCloseImport = useCallback(() => setImporting(false), []);
    const onImportDeck = async (code: string) => {
        try {
            const imported = await importDeck.mutateAsync({ code });
            clearSaveError();
            setSelectedRuleset(imported.ruleset);
            setDeck(imported.cards);
            setDeckName(imported.name);
            setSelectedDeckId(imported.id);
            setImporting(false);
        } catch { /* shown in the modal */ }
    };
    const onAskDelete = () => {
        setDeleteFailed(false);
        setConfirmingDelete(true);
    };
    const onCancelDelete = useCallback(() => setConfirmingDelete(false), []);
    const onDeleteDeck = async () => {
        if (!hasDeckSelected) return;
        setDeleteFailed(false);
        try {
            await deleteDeck(selectedDeckId);
        } catch {
            setDeleteFailed(true);
            return;
        }
        setConfirmingDelete(false);
        setDeck({ main: [], side: getDefaultSide(rulesets[selectedRuleset]) });
        setSelectedDeckId(null);
        setDeckName('');
    };
    const onChangeRuleset = (id: string) => {
        if (id === selectedRuleset || !isRulesetId(id)) return;
        clearSaveError();
        setSelectedRuleset(id);
        setDeck({ main: [], side: getDefaultSide(rulesets[id]) });
        setDeckName('');
        setSelectedDeckId(null);
    };

    const onSideDeckSelect = (id: string) => {
        const sideDeck = rulesets[selectedRuleset].sideDecks[id];
        // Picking the same one again keeps its mix of cards
        if (!isSideDeck(sideDeck, deck.side)) setSide(getSideDeckPrintIds(sideDeck));
    };
    const onClosePreview = useCallback(() => setPreviewingSide(false), []);

    /* eslint-disable react-hooks/exhaustive-deps */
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
    // Nothing to validate until a deck is selected
    const problems = useMemo(() => hasDeckSelected ? getDeckProblems(selectedRuleset, deck) : [], [hasDeckSelected, selectedRuleset, deck]);
    const invalidPrints = useMemo(() => new Set(problems.flatMap(p => 'printId' in p ? [p.printId] : [])), [problems]);
    // Banned cards go first, so turning them on shows them right away
    const { bannedIds, allIds } = useMemo(() => {
        const prints = entries(rulesets[selectedRuleset].prints);
        const bannedIds = prints.filter(([, print]) => print.banned).map(([id]) => id);
        return { bannedIds, allIds: [...bannedIds, ...prints.filter(([, print]) => !print.banned).map(([id]) => id)] };
    }, [selectedRuleset]);
    const markedPrints = useMemo(() => new Set([...invalidPrints, ...bannedIds]), [invalidPrints, bannedIds]);
    const addedPrint = addedPrintId ? rulesets[selectedRuleset].prints[addedPrintId] : null;

    const sideEntries = entries(rulesets[selectedRuleset].sideDecks);
    const selectedSideDeck = sideEntries.find(([, sideDeck]) => isSideDeck(sideDeck, deck.side));
    const sideDeckName = selectedSideDeck?.[1].name ?? 'Custom';
    const draftedSideDeck = selectedSideDeck && selectedSideDeck[1].pool.length > 1 ? selectedSideDeck[1] : null;
    const sideCards = useMemo(() => deck.side.map(print => ({ print })), [deck.side]);
    const cardCount = `${deck.main.length} card${deck.main.length === 1 ? '' : 's'}`;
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
                        className={styles.deckSelect}
                        options={deckEntries.map(([, { id, name }]) => [id, name])}
                        value={selectedDeckId}
                        content={deckNameInput}
                        placeholder="Select a Deck"
                        editable
                        onSelect={id => onSelectDeck(id)}
                        onEdit={name => onDeckNameChange(name)}
                    />
                    <div className={styles.summary}>
                        {sideEntries.length > 0 && <Text size={10}>{sideDeckName} side deck</Text>}
                    </div>
                    <Button className={styles.action} title="New Deck" disabled={!canMakeNew} onClick={onCreateDeck}>
                        <span className={styles.actionIcon}><Sprite sheet={Spritesheets.icons} name="plus" /></span>
                        <Text size={10} className={styles.wideOnly}>New</Text>
                    </Button>
                    <Button
                        className={classNames(styles.action, { [styles.unsaved]: isDirty })}
                        title="Save Deck"
                        disabled={!isDirty || isSaving}
                        onClick={onSaveDeck}
                    >
                        <span className={styles.actionIcon}><Sprite sheet={Spritesheets.icons} name="disk" /></span>
                        <Text size={10} className={styles.wideOnly}>Save</Text>
                    </Button>
                    <Button className={styles.action} title="Delete Deck" disabled={!hasDeckSelected || isDeleting} onClick={onAskDelete}>
                        <span className={styles.actionIcon}><Sprite sheet={Spritesheets.icons} name="trash" /></span>
                        <Text size={10} className={styles.wideOnly}>Delete</Text>
                    </Button>
                    <div className={styles.menuAnchor}>
                        <Button className={classNames(styles.action, styles.menuToggle)} title="Deck Options" onClick={() => setMenuOpen(open => !open)}>
                            <span className={styles.actionIcon}><Sprite sheet={Spritesheets.icons} name="dots" /></span>
                        </Button>
                        {menuOpen && <div className={styles.menuBackdrop} onClick={() => setMenuOpen(false)} />}
                        {menuOpen && <Box className={styles.menu}>
                            <Text>Ruleset</Text>
                            <Select
                                className={styles.menuSelect}
                                options={entries(rulesets).map(([id, ruleset]) => [id, ruleset.name])}
                                value={selectedRuleset}
                                onSelect={id => onChangeRuleset(id)}
                            />
                            {sideEntries.length > 0 && <><Text>Side Deck</Text>
                                <div className={styles.menuRow}>
                                    <Select
                                        className={styles.menuSelect}
                                        options={sideEntries.map(([id, sideDeck]) => [id, sideDeck.name])}
                                        value={selectedSideDeck?.[0] ?? ''}
                                        content={sideDeckName}
                                        onSelect={onSideDeckSelect}
                                    />
                                    <Button className={styles.previewButton} title={draftedSideDeck ? 'Edit Side Deck' : 'Preview Side Deck'} onClick={() => setPreviewingSide(true)}>
                                        <Sprite sheet={Spritesheets.icons} name={draftedSideDeck ? 'pencil' : 'eye'} />
                                    </Button>
                                </div></>}
                            <div className={styles.menuRow}>
                                <Button className={styles.menuButton} title="Share Deck" disabled={!hasDeckSelected} onClick={onShareDeck}>
                                    <Text>Share</Text>
                                </Button>
                                <Button className={styles.menuButton} title="Import Deck" disabled={!canImport} onClick={onOpenImport}>
                                    <Text>Import</Text>
                                </Button>
                            </div>
                            <Button className={styles.menuButton} disabled={!deck.main.length} onClick={onClearDeck}>
                                <Text>Clear {cardCount}</Text>
                            </Button>
                        </Box>}
                    </div>
                </div>
                {hasDeckSelected && <DeckStatus deck={deck} ruleset={selectedRuleset} problems={problems} />}
                {errorSaving && <div role="alert"><Text size={12}>
                    {SAVE_ERROR_CODES.includes(errorSaving.data?.code ?? '') ? errorSaving.message : 'Could not save the deck. Try again.'}
                </Text></div>}
            </Box>
            <div className={styles.deck}>
                {!deck.main.length && <div className={styles.emptyDeck}>
                    <Text size={14} className={styles.wideOnly}>No cards in your deck, add them by selecting them on the right</Text>
                    <Text size={14} className={styles.narrowOnly}>No cards in your deck yet</Text>
                    <Button className={classNames(styles.narrowOnly, styles.emptyAdd)} onClick={() => setMobileTab('cards')}>
                        <Text size={12}>Add Cards</Text>
                    </Button>
                </div>}
                <PrintList editable centered prints={deck.main} invalid={invalidPrints} onSelect={onDeckPrintSelect} ruleset={selectedRuleset} />
            </div>
            <div className={styles.prints}>
                <Box className={styles.printsBar}>
                    <Text size={10}>Banned cards</Text>
                    <div className={styles.toggle}>
                        {[false, true].map(value => <Button
                            key={String(value)}
                            className={classNames(styles.toggleOption, { [styles.toggled]: showBanned === value })}
                            onClick={() => setShowBanned(value)}
                        >
                            <Text size={10}>{value ? 'On' : 'Off'}</Text>
                        </Button>)}
                    </div>
                </Box>
                {hasTemples(selectedRuleset)
                    ? <TempleSections key={selectedRuleset} bannedIds={showBanned ? bannedIds : NO_IDS} counts={printCounts} invalid={markedPrints} onSelect={onPrintSelect} ruleset={selectedRuleset} />
                    : <PrintList editable centered showNames prints={showBanned ? allIds : undefined} counts={printCounts} invalid={markedPrints} onSelect={onPrintSelect} ruleset={selectedRuleset} />}
            </div>
            {addedPrint && <div className={styles.added} role="status">
                <Text size={10}>Added {addedPrint.name}</Text>
            </div>}
            {confirmingDelete && hasDeckSelected && <ConfirmModal
                title="Delete deck?"
                confirmLabel="Delete"
                error={deleteFailed ? 'Could not delete the deck. Try again.' : undefined}
                busy={isDeleting}
                onConfirm={onDeleteDeck}
                onCancel={onCancelDelete}
            >
                {`"${decks[selectedDeckId].name}" and its ${savedCount} card${savedCount === 1 ? '' : 's'} will be deleted. This can't be undone.`}
            </ConfirmModal>}
            {leaveGuard.isLeaving && <ConfirmModal
                title="Leave without saving?"
                confirmLabel="Leave"
                onConfirm={leaveGuard.leave}
                onCancel={leaveGuard.stay}
            >
                {deckName ? `Your changes to "${deckName}" will be lost.` : 'Your changes to this deck will be lost.'}
            </ConfirmModal>}
            {sharing && hasDeckSelected && <ShareDeckModal
                name={decks[selectedDeckId].name}
                code={decks[selectedDeckId].shareCode}
                unsaved={isDirty}
                failed={shareDeck.isError}
                onClose={onCloseShare}
            />}
            {importing && <ImportDeckModal
                busy={importDeck.isPending}
                error={importDeck.error?.message}
                onEdit={importDeck.reset}
                onImport={onImportDeck}
                onClose={onCloseImport}
            />}
            {previewingSide && draftedSideDeck && <SideDraftModal
                sideDeck={draftedSideDeck}
                cards={deck.side}
                ruleset={selectedRuleset}
                onDone={setSide}
                onClose={onClosePreview}
            />}
            {previewingSide && !draftedSideDeck && <Modal title={`Side Deck: ${sideDeckName}`} className={styles.sidePreview} onClose={onClosePreview}>
                <SideSpread cards={sideCards} ruleset={selectedRuleset} />
                <Button className={styles.previewClose} onClick={onClosePreview}>
                    <Text size={12}>Close</Text>
                </Button>
            </Modal>}
            <div className={styles.tabs} role="tablist">
                <Button
                    className={classNames(styles.tab, { [styles.activeTab]: mobileTab === 'deck' })}
                    onClick={() => setMobileTab('deck')}
                >
                    <Text size={12}>Deck</Text>
                    <span className={styles.tabCount}><Text size={10}>{deck.main.length}</Text></span>
                </Button>
                <Button
                    className={classNames(styles.tab, { [styles.activeTab]: mobileTab === 'cards' })}
                    onClick={() => setMobileTab('cards')}
                >
                    <Sprite sheet={Spritesheets.icons} name="plus" />
                    <Text size={12}>Add Cards</Text>
                </Button>
            </div>
        </div>
    );
}

const COUNTED: DeckProblem['type'][] = ['cards', 'rares', 'temples'];

/** Whether the deck can be played, with how it stands on each of the ruleset's deck rules. */
function DeckStatus({ deck, ruleset, problems }: { deck: DeckCards, ruleset: RulesetId, problems: DeckProblem[] }) {
    const { minCards, maxCards, maxRares, maxTemples } = rulesets[ruleset].deckRules;
    const temples = getTemples(ruleset, deck.main).length;
    const has = (type: DeckProblem['type']) => problems.some(p => p.type === type);
    const failed = (type: DeckProblem['type']) => classNames({ [styles.failed]: has(type) });
    return <div className={styles.status} role="status">
        <span className={classNames(styles.verdict, { [styles.invalid]: problems.length })}>
            <Text size={10}>{problems.length ? 'Invalid' : 'Valid'}</Text>
        </span>
        <Text size={10} className={failed('cards')}>{deck.main.length} cards ({minCards} to {maxCards})</Text>
        <Text size={10} className={failed('rares')}>{countRares(ruleset, deck)} rares (max {maxRares})</Text>
        {maxTemples != null && <Text size={10} className={failed('temples')}>{temples} temple{temples === 1 ? '' : 's'} (max {maxTemples})</Text>}
        {problems.filter(p => !COUNTED.includes(p.type)).map(({ message }) => (
            <Text key={message} size={10} className={styles.failed}>{message}</Text>
        ))}
    </div>;
}

interface SideDraftModalProps {
    sideDeck: SideDeck;
    cards: string[];
    ruleset: RulesetId;
    onDone: (ids: string[]) => void;
    onClose: () => void;
}
/** Picks how many of each card in its pool a side deck has. Nothing changes until it's full and Done is pressed. */
function SideDraftModal({ sideDeck: { name, size, pool }, cards, ruleset, onDone, onClose }: SideDraftModalProps) {
    const [ids, setIds] = useState(() => sortSideDeck(pool, cards));
    const spread = useMemo(() => ids.map(print => ({ print })), [ids]);
    const { prints } = rulesets[ruleset];
    const isFull = ids.length >= size;
    const add = (id: string) => setIds(ids => sortSideDeck(pool, [...ids, id]));
    const remove = (id: string) => setIds(ids => ids.filter((_, i) => i !== ids.indexOf(id)));

    return <Modal title={`Side Deck: ${name}`} className={styles.sidePreview} onClose={onClose}>
        <SideSpread cards={spread} ruleset={ruleset} />
        <div className={styles.sideCount} role="status">
            <Text size={12} className={classNames({ [styles.failed]: !isFull })}>{ids.length} of {size} cards</Text>
        </div>
        <div className={styles.sidePool}>
            {pool.map(id => {
                const count = ids.filter(other => other === id).length;
                return <div key={id} className={styles.sidePick}>
                    <CardSprite print={prints[id]} ruleset={ruleset} />
                    <div className={styles.sideStepper}>
                        <Button className={styles.sideStep} title={`Remove ${prints[id].name}`} disabled={!count} onClick={() => remove(id)}>
                            <Sprite className={styles.sideStepIcon} sheet={rangeSheet} name="decr" />
                        </Button>
                        <Text size={12}>{count}</Text>
                        <Button className={styles.sideStep} title={`Add ${prints[id].name}`} disabled={isFull} onClick={() => add(id)}>
                            <Sprite className={styles.sideStepIcon} sheet={rangeSheet} name="incr" />
                        </Button>
                    </div>
                </div>;
            })}
        </div>
        <div className={styles.sideActions}>
            <Button className={styles.previewClose} onClick={onClose}><Text size={12}>Cancel</Text></Button>
            <Button className={classNames(styles.previewClose, styles.sideDone)} border="--ui" disabled={!isFull} onClick={() => { onDone(ids); onClose(); }}>
                <Text size={12}>Done</Text>
            </Button>
        </div>
    </Modal>;
}

const SIDE_SPREAD_PADDING = 20;
/** The side deck laid out like the hand: hover (or touch and drag, on phones) to look through it. */
function SideSpread({ cards, ruleset }: { cards: CardOrPrint[], ruleset: RulesetId }) {
    const scrubber = useCardScrub({ count: cards.length, padding: SIDE_SPREAD_PADDING });
    return <div className={styles.sideSpread} {...scrubber.handlers}>
        <CardSelection ref={scrubber.ref} cards={cards} padding={SIDE_SPREAD_PADDING} peek={scrubber.peek} ruleset={ruleset} hoverBorder />
    </div>;
}
