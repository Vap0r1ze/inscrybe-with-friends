import styles from './TempleSections.module.css';
import classNames from 'classnames';
import { memo, useMemo, useState } from 'react';
import { Button } from '@/components/inputs/Button';
import { PixelIcon } from './PixelIcon';
import { PrintList } from './PrintList';
import { Text } from './Text';
import { RulesetId } from '@/lib/defs/prints';
import { TEMPLE_NAMES, getTemplePrints } from '@/lib/defs/temples';

interface TempleSectionsProps {
    ruleset: RulesetId;
    bannedIds?: string[];
    counts?: Partial<Record<string, number>>;
    invalid?: ReadonlySet<string>;
    remembered?: Record<string, boolean>;
    onSelect: (id: string) => void;
    className?: string;
}
export const TempleSections = memo(function TempleSections({ ruleset, bannedIds = [], counts, invalid, remembered, onSelect, className }: TempleSectionsProps) {
    const temples = useMemo(() => getTemplePrints(ruleset), [ruleset]);
    const [toggled, setToggled] = useState(() => ({ ...remembered }));
    const toggle = (id: string, open: boolean) => {
        setToggled(toggled => ({ ...toggled, [id]: open }));
        if (remembered) remembered[id] = open;
    };
    const sections = [
        ...bannedIds.length ? [{ id: 'banned', name: 'Banned', ids: bannedIds }] : [],
        ...temples.map(({ temple, ids }) => ({ id: temple as string, name: TEMPLE_NAMES[temple], ids })),
    ];
    const firstTemple = temples[0].temple as string;

    return <div className={classNames(styles.sections, className)}>
        {sections.map(({ id, name, ids }) => {
            const open = toggled[id] ?? (id === 'banned' || id === firstTemple);
            const inDeck = ids.reduce((sum, print) => sum + (counts?.[print] ?? 0), 0);
            return <section key={id} aria-label={name}>
                <Button
                    className={classNames(styles.header, { [styles.open]: open, [styles.unused]: counts && !inDeck })}
                    border={open ? '--flow' : '--ui'}
                    expanded={open}
                    onClick={() => toggle(id, !open)}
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
