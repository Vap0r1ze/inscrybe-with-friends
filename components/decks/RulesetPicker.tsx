import styles from './RulesetPicker.module.css';
import { Button } from '@/components/inputs/Button';
import { Modal } from '@/components/ui/Modal';
import { Text } from '@/components/ui/Text';
import { RulesetId, rulesets } from '@/lib/defs/prints';
import { hasSideDecks } from '@/lib/engine/Card';
import { entries } from '@/lib/utils';

function describeRules(id: RulesetId) {
    const { minCards, maxCards, maxTemples } = rulesets[id].deckRules;
    const extras = [
        maxTemples != null && `max ${maxTemples} temples`,
        hasSideDecks(rulesets[id]) && 'side deck',
    ].filter(Boolean);
    return [`${minCards} to ${maxCards} cards`, ...extras].join(', ');
}

export interface RulesetPickerProps {
    disabled?: boolean;
    onPick: (id: RulesetId) => void;
}
export function RulesetPicker({ disabled, onPick }: RulesetPickerProps) {
    return <div className={styles.rulesets}>
        {entries(rulesets).map(([id, { name }]) => (
            <Button key={id} className={styles.ruleset} disabled={disabled} onClick={() => onPick(id)}>
                <Text size={12}>{name}</Text>
                <Text size={9} className={styles.rules}>{describeRules(id)}</Text>
            </Button>
        ))}
    </div>;
}

export function NewDeckModal({ onPick, onClose }: Pick<RulesetPickerProps, 'onPick'> & { onClose: () => void }) {
    return <Modal title="New deck" onClose={onClose}>
        <Text size={12}>Pick a ruleset</Text>
        <RulesetPicker onPick={onPick} />
        <Button className={styles.cancel} onClick={onClose}><Text size={12}>Cancel</Text></Button>
    </Modal>;
}
