import styles from './edit-decks.module.css';
import { useRulebookRuleset } from '@/hooks/useRulebook';
import { RulesetId, rulesets } from '@/lib/defs/prints';
import { entries } from '@/lib/utils';
import { PointerEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import { Sprite } from '@/components/sprites/Sprite';
import { Spritesheets } from '@/lib/spritesheets';
import { useDeckEditor } from '@/hooks/useDeckEditor';
import { useCardDrag } from '@/hooks/useCardDrag';
import { useLeaveGuard } from '@/hooks/useLeaveGuard';
import { useMusic } from '@/hooks/useMusic';
import { PrintList } from '@/components/ui/PrintList';
import { TempleSections } from '@/components/ui/TempleSections';
import { SideDeckModal } from '@/components/decks/SideDeckModal';
import { DeckControls } from '@/components/decks/DeckControls';
import { NewDeckModal, RulesetPicker } from '@/components/decks/RulesetPicker';
import { DeleteDeckModal } from '@/components/decks/DeleteDeckModal';
import { Text } from '@/components/ui/Text';
import { SearchBox } from '@/components/inputs/SearchBox';
import { CardSprite } from '@/components/sprites/CardSprite';
import cursors from '@/styles/cursors.module.css';
import { Button } from '@/components/inputs/Button';
import { Box } from '@/components/ui/Box';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { ImportDeckModal, ShareDeckModal } from '@/components/play/DeckCodeModals';

// On phones the editor shows one of these at a time, picked from the tab bar
type MobileTab = 'deck' | 'cards';

const NO_IDS: string[] = [];

export default function EditDecks() {
    useMusic('lobby', { muffled: true });
    const editor = useDeckEditor();
    const { deck, ruleset, saved, problems, addCard, moveCard, removeCard } = editor;
    useRulebookRuleset(ruleset);
    const leaveGuard = useLeaveGuard(editor.hasUnsavedWork);

    const [mobileTab, setMobileTab] = useState<MobileTab>('deck');
    const [showBanned, setShowBanned] = useState(false);
    const [pickingRuleset, setPickingRuleset] = useState(false);
    const [confirmingDelete, setConfirmingDelete] = useState(false);
    const [sideDeckOpen, setSideDeckOpen] = useState(false);
    const [sharing, setSharing] = useState(false);
    const [importing, setImporting] = useState(false);
    const [searchInput, setSearch] = useState('');
    const search = searchInput.trim();
    const openTemples = useRef<Record<string, boolean>>({});
    const [addedPrintId, showAdded] = useAddedPrint();

    const closeNew = useCallback(() => setPickingRuleset(false), []);
    const closeDelete = useCallback(() => setConfirmingDelete(false), []);
    const closeSideDeck = useCallback(() => setSideDeckOpen(false), []);
    const closeShare = useCallback(() => setSharing(false), []);
    const closeImport = useCallback(() => setImporting(false), []);

    const onNewDeck = (id: RulesetId) => {
        setPickingRuleset(false);
        setMobileTab('deck');
        setSearch('');
        editor.create(id);
    };
    const onShareDeck = () => {
        setSharing(true);
        editor.share();
    };
    const onOpenImport = () => {
        editor.importing.reset();
        setImporting(true);
    };
    const onImportDeck = async (code: string) => {
        try {
            await editor.importCode(code);
            setImporting(false);
        } catch { /* shown in the modal */ }
    };
    const onPrintSelect = useCallback((id: string) => {
        addCard(id);
        showAdded(id);
    }, [addCard, showAdded]);
    const onDeckPrintSelect = useCallback((id: string, idx: number) => removeCard(idx), [removeCard]);

    const deckRef = useRef<HTMLDivElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const ghostRef = useRef<HTMLDivElement>(null);
    const { drag, grabCard } = useCardDrag({
        deckRef, listRef, ghostRef,
        count: deck.main.length,
        onInsert: addCard,
        onMove: moveCard,
        onRemove: removeCard,
    });
    const onListGrab = useCallback((event: PointerEvent<HTMLElement>, id: string) => grabCard(event, id, null), [grabCard]);
    const draggedPrint = drag && ruleset ? rulesets[ruleset].prints[drag.id] : null;

    const printCounts = useMemo(() => {
        const counts: Partial<Record<string, number>> = {};
        for (const id of deck.main) counts[id] = (counts[id] ?? 0) + 1;
        return counts;
    }, [deck.main]);
    const invalidPrints = useMemo(() => new Set(problems.flatMap(p => 'printId' in p ? [p.printId] : [])), [problems]);
    // Banned cards go first, so turning them on shows them right away
    const bannedIds = useMemo(() => (
        ruleset ? entries(rulesets[ruleset].prints).filter(([, print]) => print.banned).map(([id]) => id) : NO_IDS
    ), [ruleset]);
    const markedPrints = useMemo(() => new Set([...invalidPrints, ...bannedIds]), [invalidPrints, bannedIds]);
    const addedPrint = addedPrintId && ruleset ? rulesets[ruleset].prints[addedPrintId] : null;

    return (
        <div className={classNames(styles.editor, {
            [styles.starting]: !ruleset,
            [styles.deckTab]: mobileTab === 'deck',
            [styles.cardsTab]: mobileTab === 'cards',
        })}>
            <DeckControls
                editor={editor}
                sideDeckOpen={sideDeckOpen}
                onOpenSideDeck={() => setSideDeckOpen(true)}
                onNew={() => setPickingRuleset(true)}
                onDelete={() => setConfirmingDelete(true)}
                onShare={onShareDeck}
                onImport={onOpenImport}
            />
            {!ruleset && <div className={styles.start}>
                <Box className={styles.startBox}>
                    <Text size={16}>New deck</Text>
                    <Text size={12}>Pick a ruleset</Text>
                    <RulesetPicker disabled={!editor.canCreate} onPick={onNewDeck} />
                    <Button className={styles.startImport} disabled={!editor.canImport} onClick={onOpenImport}>
                        <Text size={12}>Import Deck</Text>
                    </Button>
                </Box>
            </div>}
            {ruleset && <><div ref={deckRef} className={classNames(styles.deck, { [styles.dropping]: drag && drag.slot != null })}>
                {!deck.main.length && drag?.slot == null && <div className={styles.emptyDeck}>
                    <Text size={14} className={styles.wideOnly}>No cards in your deck, click cards on the right or drag them here</Text>
                    <Text size={14} className={styles.narrowOnly}>No cards in your deck yet</Text>
                    <Button className={classNames(styles.narrowOnly, styles.emptyAdd)} onClick={() => setMobileTab('cards')}>
                        <Text size={12}>Add Cards</Text>
                    </Button>
                </div>}
                <PrintList editable centered prints={deck.main} invalid={invalidPrints} onSelect={onDeckPrintSelect} onGrab={grabCard} slot={drag?.slot} lifted={drag?.from} ruleset={ruleset} />
            </div>
            <div ref={listRef} className={styles.prints}>
                <Box className={styles.printsBar}>
                    <SearchBox className={styles.searchBox} placeholder="Search cards or sigils" value={searchInput} onChange={setSearch} />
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
                <TempleSections key={`${ruleset} ${!!search}`} className={styles.sections} search={search} remembered={search ? undefined : openTemples.current} onGrab={onListGrab} bannedIds={showBanned ? bannedIds : NO_IDS} counts={printCounts} invalid={markedPrints} onSelect={onPrintSelect} ruleset={ruleset} />
            </div></>}
            {drag && draggedPrint && ruleset && <>
                <div className={classNames(styles.dragCover, cursors.clickable)} />
                <div ref={ghostRef} className={classNames(styles.ghost, { [styles.removing]: drag.removing })}>
                    <CardSprite print={draggedPrint} ruleset={ruleset} />
                    {drag.removing && <span className={styles.removeLabel}><Text size={10}>Remove</Text></span>}
                </div>
            </>}
            {addedPrint && <div className={styles.added} role="status">
                <Text size={10}>Added {addedPrint.name}</Text>
            </div>}
            {pickingRuleset && <NewDeckModal onPick={onNewDeck} onClose={closeNew} />}
            {confirmingDelete && saved && <DeleteDeckModal editor={editor} onClose={closeDelete} />}
            {leaveGuard.isLeaving && <ConfirmModal
                title="Leave without saving?"
                confirmLabel="Leave"
                onConfirm={leaveGuard.leave}
                onCancel={leaveGuard.stay}
            >
                {editor.name ? `Your changes to "${editor.name}" will be lost.` : 'Your changes to this deck will be lost.'}
            </ConfirmModal>}
            {sharing && saved && <ShareDeckModal
                name={saved.name}
                code={saved.shareCode}
                unsaved={editor.isDirty}
                failed={editor.sharing.isError}
                onClose={closeShare}
            />}
            {importing && <ImportDeckModal
                busy={editor.importing.isPending}
                error={editor.importing.error?.message}
                onEdit={editor.importing.reset}
                onImport={onImportDeck}
                onClose={closeImport}
            />}
            {sideDeckOpen && ruleset && <SideDeckModal
                name={editor.sideDeck.name}
                drafted={editor.sideDeck.drafted}
                cards={deck.side}
                ruleset={ruleset}
                onDone={editor.setSide}
                onClose={closeSideDeck}
            />}
            {ruleset && <div className={styles.tabs} role="tablist">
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
            </div>}
        </div>
    );
}

function useAddedPrint() {
    const [printId, setPrintId] = useState<string | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    useEffect(() => () => clearTimeout(timer.current), []);
    const show = useCallback((id: string) => {
        setPrintId(id);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setPrintId(null), 1500);
    }, []);
    return [printId, show] as const;
}
