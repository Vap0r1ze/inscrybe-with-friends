import styles from './DeckCodeModals.module.css';
import { useState } from 'react';
import { Button } from '@/components/inputs/Button';
import { Avatar } from '@/components/ui/Avatar';
import { Modal } from '@/components/ui/Modal';
import { Text } from '@/components/ui/Text';
import { RulesetId, rulesets } from '@/lib/defs/prints';
import { hasSideDecks, isSideDeck } from '@/lib/engine/Card';
import { DeckCards, SHARE_CODE_LENGTH } from '@/lib/engine/Deck';
import { trpc } from '@/lib/trpc';

export interface ShareDeckModalProps {
    name: string;
    /** Missing until the server has made one */
    code: string | null;
    /** The open deck has edits that the code doesn't give out yet */
    unsaved: boolean;
    failed: boolean;
    onClose: () => void;
}
export function ShareDeckModal({ name, code, unsaved, failed, onClose }: ShareDeckModalProps) {
    const [copied, setCopied] = useState(false);
    const onCopy = () => {
        if (code) navigator.clipboard.writeText(code).then(() => setCopied(true)).catch(() => {});
    };
    return <Modal title="Share deck" onClose={onClose}>
        <Text size={12}>{`Anyone with this code can import a copy of "${name}".`}</Text>
        <input
            className={styles.code}
            readOnly
            value={code ?? ''}
            placeholder={failed ? '' : '...'}
            onFocus={e => e.target.select()}
            aria-label="Share code"
        />
        {failed && <Text size={12} className={styles.error}>Could not make a code. Try again.</Text>}
        {unsaved && <Text size={12} className={styles.error}>Your unsaved changes are not included.</Text>}
        <div className={styles.actions}>
            <Button className={styles.button} onClick={onClose}><Text size={12}>Close</Text></Button>
            <Button className={styles.primary} border="--ui" disabled={!code} onClick={onCopy}>
                <Text size={12}>{copied ? 'Copied' : 'Copy Code'}</Text>
            </Button>
        </div>
    </Modal>;
}

function describeCards(ruleset: RulesetId, { main, side }: DeckCards) {
    const count = `${main.length} card${main.length === 1 ? '' : 's'}`;
    if (!hasSideDecks(rulesets[ruleset])) return count;
    const sideDeck = Object.values(rulesets[ruleset].sideDecks).find(sideDeck => isSideDeck(sideDeck, side));
    return `${count} with ${sideDeck?.name ?? 'a custom side deck'}`;
}

export interface ImportDeckModalProps {
    busy: boolean;
    error?: string;
    /** The code changed, so an earlier error no longer applies */
    onEdit: () => void;
    onImport: (code: string) => void;
    onClose: () => void;
}
export function ImportDeckModal({ busy, error, onEdit, onImport, onClose }: ImportDeckModalProps) {
    const [code, setCode] = useState('');
    const isComplete = code.length === SHARE_CODE_LENGTH;
    const shared = trpc.decks.getShared.useQuery({ code }, { enabled: isComplete, retry: false });
    const deck = isComplete ? shared.data : undefined;

    let problem = error;
    if (isComplete && shared.isError) problem ??= 'Could not look up this code. Try again.';
    if (deck === null) problem ??= 'No deck has this code';

    return <Modal title="Import deck" locked={busy} onClose={onClose}>
        <Text size={12}>Enter a share code to add a copy of that deck to yours.</Text>
        <input
            className={styles.code}
            autoFocus
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            readOnly={busy}
            placeholder={'-'.repeat(SHARE_CODE_LENGTH)}
            value={code}
            onChange={(e) => {
                setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, SHARE_CODE_LENGTH));
                onEdit();
            }}
            onKeyDown={(e) => {
                if (e.key === 'Enter' && deck && !busy) onImport(code);
            }}
            aria-label="Share code"
        />
        <div className={styles.result} role="status">
            {deck && !problem && <>
                <div className={styles.by}>
                    <Text size={12}>{deck.name} by</Text>
                    <Avatar name={deck.owner.name} userId={deck.owner.id} size={14} />
                    <Text size={12}>{deck.owner.name}</Text>
                </div>
                <Text size={10}>{describeCards(deck.ruleset, deck.cards)}</Text>
            </>}
            {problem && <Text size={12} className={styles.error}>{problem}</Text>}
        </div>
        <div className={styles.actions}>
            <Button className={styles.button} disabled={busy} onClick={onClose}><Text size={12}>Cancel</Text></Button>
            <Button className={styles.primary} border="--ui" disabled={!deck || busy} onClick={() => onImport(code)}>
                <Text size={12}>Import</Text>
            </Button>
        </div>
    </Modal>;
}
