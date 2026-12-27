import styles from './PrintList.module.css';
import { RulesetId, rulesets } from '@/lib/defs/prints';
import { entries } from '@/lib/utils';
import { CardSprite } from '../sprites/CardSprite';
import { Text } from './Text';
import classNames from 'classnames';
import cursors from '@/styles/cursors.module.css';
import { memo, useMemo } from 'react';
import { HoverBorder } from './HoverBorder';
import { RulebookSpot } from './RulebookSpot';

export interface PrintListProps {
    ruleset: RulesetId;
    onSelect?: (id: string, index: number) => void;
    editable?: boolean;
    stacked?: boolean;
    showNames?: boolean;
    /** Centers the columns on phones and tablets. The last row still fills from the left. */
    centered?: boolean;
    prints?: string[];
    // How many of each print are in the deck, shown as a badge on the card
    counts?: Partial<Record<string, number>>;
    /** Prints that break the deck rules, marked with a red badge. */
    invalid?: ReadonlySet<string>;
    gap?: number;
}
export const PrintList = memo(function PrintList({ onSelect, editable, stacked, showNames, centered, prints, counts, invalid, ruleset }: PrintListProps) {
    const allPrints = useMemo(() => {
        return rulesets[ruleset].prints;
    }, [ruleset]);
    const allPrintEntries = useMemo(() => {
        return entries(allPrints).filter(([id, print]) => !print.banned);
    }, [allPrints]);
    const printEntries = prints?.map(id => [id, allPrints[id]] as const) ?? allPrintEntries;

    return (
        <div className={classNames(styles.prints, {
            [styles.editable]: editable,
            [styles.centered]: centered,
        })}>
            {printEntries.map(([id, print], index) => (
                <div
                    key={index}
                    className={classNames(styles.print, {
                        [cursors.clickable]: editable,
                        [styles.stacked]: stacked && printEntries[index + 1]?.[0] === id,
                    })}
                    data-hover-target
                    data-hover-blip
                    onClick={() => onSelect?.(id, index)}
                >
                    {showNames && <RulebookSpot className={styles.printName} tag={`print:${id}`}>
                        <Text fit>{print.name}</Text>
                    </RulebookSpot>}
                    <CardSprite print={print} ruleset={ruleset} />
                    {(!!counts?.[id] || invalid?.has(id)) && <div className={classNames(styles.count, {
                        [styles.countNamed]: showNames,
                        [styles.countInvalid]: invalid?.has(id),
                    })}>
                        <Text size={10}>{counts?.[id] ?? '!'}</Text>
                    </div>}
                    <HoverBorder color="--ui" top={showNames ? -1 : 0}/>
                </div>
            ))}
        </div>
    );
});
