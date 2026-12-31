import styles from './edit-decks.module.css';
import { useRulebookRuleset } from '@/hooks/useRulebook';
import { RulesetId, rulesets } from '@/lib/defs/prints';
import { entries } from '@/lib/utils';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import { Sprite } from '@/components/sprites/Sprite';
import { Spritesheets } from '@/lib/spritesheets';
import { useDeckEditor } from '@/hooks/useDeckEditor';
import { useLeaveGuard } from '@/hooks/useLeaveGuard';
import { useMusic } from '@/hooks/useMusic';
import { PrintList } from '@/components/ui/PrintList';
import { TempleSections } from '@/components/ui/TempleSections';
import { SideDeckModal } from '@/components/decks/SideDeckModal';
import { DeckControls } from '@/components/decks/DeckControls';
import { NewDeckModal, RulesetPicker } from '@/components/decks/RulesetPicker';
import { DeleteDeckModal } from '@/components/decks/DeleteDeckModal';
import { Text } from '@/components/ui/Text';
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
    const { deck, ruleset, saved, problems, addCard, removeCard } = editor;
    useRulebookRuleset(ruleset);
    const leaveGuard = useLeaveGuard(editor.hasUnsavedWork);

    const [mobileTab, setMobileTab] = useState<MobileTab>('deck');
    const [showBanned, setShowBanned] = useState(false);
    const [pickingRuleset, setPickingRuleset] = useState(false);
    const [confirmingDelete, setConfirmingDelete] = useState(false);
    const [sideDeckOpen, setSideDeckOpen] = useState(false);
    const [sharing, setSharing] = useState(false);
    const [importing, setImporting] = useState(false);
    const [addedPrintId, showAdded] = useAddedPrint();

    const closeNew = useCallback(() => setPickingRuleset(false), []);
    const closeDelete = useCallback(() => setConfirmingDelete(false), []);
    const closeSideDeck = useCallback(() => setSideDeckOpen(false), []);
    const closeShare = useCallback(() => setSharing(false), []);
    const closeImport = useCallback(() => setImporting(false), []);

    const onNewDeck = (id: RulesetId) => {
        setPickingRuleset(false);
        setMobileTab('deck');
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
            {ruleset && <><div className={styles.deck}>
                {!deck.main.length && <div className={styles.emptyDeck}>
                    <Text size={14} className={styles.wideOnly}>No cards in your deck, add them by selecting them on the right</Text>
                    <Text size={14} className={styles.narrowOnly}>No cards in your deck yet</Text>
                    <Button className={classNames(styles.narrowOnly, styles.emptyAdd)} onClick={() => setMobileTab('cards')}>
                        <Text size={12}>Add Cards</Text>
                    </Button>
                </div>}
                <PrintList editable centered prints={deck.main} invalid={invalidPrints} onSelect={onDeckPrintSelect} ruleset={ruleset} />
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
                <TempleSections key={ruleset} bannedIds={showBanned ? bannedIds : NO_IDS} counts={printCounts} invalid={markedPrints} onSelect={onPrintSelect} ruleset={ruleset} />
            </div></>}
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
