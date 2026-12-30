import styles from './TempleSections.module.css';
import classNames from 'classnames';
import { memo, useMemo, useState } from 'react';
import { Button } from '@/components/inputs/Button';
import { PixelIcon } from '@/components/ui/PixelIcon';
import { PrintList } from '@/components/ui/PrintList';
import { Text } from '@/components/ui/Text';
import { RulesetId } from '@/lib/defs/prints';
import { TEMPLE_NAMES, getTemplePrints } from '@/lib/defs/temples';

interface TempleSectionsProps {
    ruleset: RulesetId;
    bannedIds: string[];
    counts: Partial<Record<string, number>>;
    invalid: ReadonlySet<string>;
    onSelect: (id: string) => void;
}
export const TempleSections = memo(function TempleSections({ ruleset, bannedIds, counts, invalid, onSelect }: TempleSectionsProps) {
    const temples = useMemo(() => getTemplePrints(ruleset), [ruleset]);
    const [toggled, setToggled] = useState<Record<string, boolean>>({});
    const sections = [
        ...bannedIds.length ? [{ id: 'banned', name: 'Banned', ids: bannedIds }] : [],
        ...temples.map(({ temple, ids }) => ({ id: temple as string, name: TEMPLE_NAMES[temple], ids })),
    ];
    const firstTemple = temples[0].temple as string;

    return <div className={styles.sections}>
        {sections.map(({ id, name, ids }) => {
            const open = toggled[id] ?? (id === 'banned' || id === firstTemple);
            const inDeck = ids.reduce((sum, print) => sum + (counts[print] ?? 0), 0);
            return <section key={id} aria-label={name}>
                <Button
                    className={classNames(styles.header, { [styles.open]: open, [styles.unused]: !inDeck })}
                    border={open ? '--flow' : '--ui'}
                    expanded={open}
                    onClick={() => setToggled(toggled => ({ ...toggled, [id]: !open }))}
                >
                    <span className={styles.caret}><PixelIcon name="play" /></span>
                    <Text size={12}>{name}</Text>
                    <Text size={9} className={styles.total}>{ids.length} card{ids.length === 1 ? '' : 's'}</Text>
                    {inDeck > 0 && <span className={styles.inDeck}><Text size={9}>{inDeck} in deck</Text></span>}
                </Button>
                {open && <div className={styles.cards}>
                    <PrintList editable centered showNames prints={ids} counts={counts} invalid={invalid} onSelect={onSelect} ruleset={ruleset} />
                </div>}
            </section>;
        })}
    </div>;
});
