import styles from './TempleSections.module.css';
import classNames from 'classnames';
import { PointerEvent, memo, useMemo, useState } from 'react';
import { Button } from '@/components/inputs/Button';
import { PixelIcon } from './PixelIcon';
import { PrintList } from './PrintList';
import { Text } from './Text';
import { RulesetId, rulesets } from '@/lib/defs/prints';
import { TEMPLE_NAMES, getTemplePrints } from '@/lib/defs/temples';
import { matchesSearch } from '@/lib/searchPrints';

interface TempleSectionsProps {
    ruleset: RulesetId;
    bannedIds?: string[];
    counts?: Partial<Record<string, number>>;
    invalid?: ReadonlySet<string>;
    remembered?: Record<string, boolean>;
    search?: string;
    onSelect: (id: string) => void;
    onGrab?: (event: PointerEvent<HTMLElement>, id: string) => void;
    className?: string;
}
export const TempleSections = memo(function TempleSections({ ruleset, bannedIds = [], counts, invalid, remembered, search = '', onSelect, onGrab, className }: TempleSectionsProps) {
    const temples = useMemo(() => getTemplePrints(ruleset), [ruleset]);
    const [toggled, setToggled] = useState(() => ({ ...remembered }));
    const toggle = (id: string, open: boolean) => {
        setToggled(toggled => ({ ...toggled, [id]: open }));
        if (remembered) remembered[id] = open;
    };
    const sections = [
        ...bannedIds.length ? [{ id: 'banned', name: 'Banned', ids: bannedIds }] : [],
        ...temples.map(({ temple, ids }) => ({ id: temple as string, name: TEMPLE_NAMES[temple], ids })),
    ].map(section => ({
        ...section,
        shown: search ? section.ids.filter(id => matchesSearch(rulesets[ruleset].prints[id], search)) : section.ids,
    })).filter(({ shown }) => !search || shown.length);
    const firstTemple = temples[0].temple as string;

    return <div className={classNames(styles.sections, className)}>
        {!sections.length && <div className={styles.none} role="status"><Text size={12}>No cards match</Text></div>}
        {sections.map(({ id, name, ids, shown }) => {
            const open = toggled[id] ?? (!!search || id === 'banned' || id === firstTemple);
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
                    <Text size={9} className={styles.total}>{search ? `${shown.length} of ` : ''}{ids.length} card{ids.length === 1 ? '' : 's'}</Text>
                    {inDeck > 0 && <span className={styles.inDeck}><Text size={9}>{inDeck} in deck</Text></span>}
                </Button>
                {open && <div className={styles.cards}>
                    <PrintList editable centered showNames prints={shown} counts={counts} invalid={invalid} onSelect={onSelect} onGrab={onGrab} ruleset={ruleset} />
                </div>}
            </section>;
        })}
    </div>;
});
