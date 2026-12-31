import styles from '@/pages/play/edit-decks.module.css';
import { useEffect, useState } from 'react';
import classNames from 'classnames';
import { Sprite } from '@/components/sprites/Sprite';
import { Select } from '@/components/inputs/Select';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/inputs/Button';
import { Box } from '@/components/ui/Box';
import type { DeckEditor } from '@/hooks/useDeckEditor';
import { rulesets } from '@/lib/defs/prints';
import { Spritesheets } from '@/lib/spritesheets';
import { entries } from '@/lib/utils';
import { DeckStatus } from './DeckStatus';

// Codes the server uses for save problems the player can act on
const SAVE_ERROR_CODES = ['FORBIDDEN', 'NOT_FOUND', 'CONFLICT'];

export interface DeckControlsProps {
    editor: DeckEditor;
    sideDeckOpen: boolean;
    onOpenSideDeck: () => void;
    onDelete: () => void;
    onShare: () => void;
    onImport: () => void;
}
export function DeckControls({ editor, sideDeckOpen, onOpenSideDeck, onDelete, onShare, onImport }: DeckControlsProps) {
    const { decks, deck, ruleset, saved, sideDeck, problems, isDirty, errorSaving } = editor;
    const [menuOpen, setMenuOpen] = useState(false);

    // Escape closes the side deck preview first, then the menu under it
    useEffect(() => {
        if (!menuOpen || sideDeckOpen) return;
        function onKeyDown(event: KeyboardEvent) {
            if (event.key === 'Escape') setMenuOpen(false);
        }
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [menuOpen, sideDeckOpen]);

    const closeMenuThen = (run: () => void) => () => {
        setMenuOpen(false);
        run();
    };

    const sideEntries = entries(rulesets[ruleset].sideDecks);
    const cardCount = `${deck.main.length} card${deck.main.length === 1 ? '' : 's'}`;
    const deckEntries = entries(decks).sort(([, { name: a }], [, { name: b }]) => a.localeCompare(b));

    // TODO: figure out how to prevent deck select from flickering on create/rename

    return <Box className={styles.controls}>
        <div className={styles.controlsRow}>
            <Select
                className={styles.deckSelect}
                options={deckEntries.map(([, { id, name }]) => [id, name])}
                value={editor.selectedId}
                content={editor.nameInput}
                placeholder="Select a Deck"
                editable
                onSelect={editor.select}
                onEdit={editor.setName}
            />
            <div className={styles.summary}>
                {sideEntries.length > 0 && <Text size={10}>{sideDeck.name} side deck</Text>}
            </div>
            <Button className={styles.action} title="New Deck" disabled={!editor.canCreate} onClick={editor.create}>
                <span className={styles.actionIcon}><Sprite sheet={Spritesheets.icons} name="plus" /></span>
                <Text size={10} className={styles.wideOnly}>New</Text>
            </Button>
            <Button
                className={classNames(styles.action, { [styles.unsaved]: isDirty })}
                title="Save Deck"
                disabled={!isDirty || editor.isSaving}
                onClick={editor.save}
            >
                <span className={styles.actionIcon}><Sprite sheet={Spritesheets.icons} name="disk" /></span>
                <Text size={10} className={styles.wideOnly}>Save</Text>
            </Button>
            <Button className={styles.action} title="Delete Deck" disabled={!saved || editor.isDeleting} onClick={onDelete}>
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
                        options={entries(rulesets).map(([id, { name }]) => [id, name])}
                        value={ruleset}
                        onSelect={editor.changeRuleset}
                    />
                    {sideEntries.length > 0 && <><Text>Side Deck</Text>
                        <div className={styles.menuRow}>
                            <Select
                                className={styles.menuSelect}
                                options={sideEntries.map(([id, sideDeck]) => [id, sideDeck.name])}
                                value={sideDeck.id ?? ''}
                                content={sideDeck.name}
                                onSelect={editor.pickSideDeck}
                            />
                            <Button className={styles.previewButton} title={sideDeck.drafted ? 'Edit Side Deck' : 'Preview Side Deck'} onClick={onOpenSideDeck}>
                                <Sprite sheet={Spritesheets.icons} name={sideDeck.drafted ? 'pencil' : 'eye'} />
                            </Button>
                        </div></>}
                    <div className={styles.menuRow}>
                        <Button className={styles.menuButton} title="Share Deck" disabled={!saved} onClick={closeMenuThen(onShare)}>
                            <Text>Share</Text>
                        </Button>
                        <Button className={styles.menuButton} title="Import Deck" disabled={!editor.canImport} onClick={closeMenuThen(onImport)}>
                            <Text>Import</Text>
                        </Button>
                    </div>
                    <Button className={styles.menuButton} disabled={!deck.main.length} onClick={editor.clearCards}>
                        <Text>Clear {cardCount}</Text>
                    </Button>
                </Box>}
            </div>
        </div>
        {saved && <DeckStatus deck={deck} ruleset={ruleset} problems={problems} />}
        {errorSaving && <div role="alert"><Text size={12}>
            {SAVE_ERROR_CODES.includes(errorSaving.data?.code ?? '') ? errorSaving.message : 'Could not save the deck. Try again.'}
        </Text></div>}
    </Box>;
}
