import styles from './CardSelection.module.css';
import { CSSProperties, memo, Ref, useEffect } from 'react';
import { AnimatePresence, motion, useReducedMotionConfig } from 'motion/react';
import classNames from 'classnames';
import cursors from '@/styles/cursors.module.css';
import { CardOrPrint } from '@/lib/engine/Card';
import { CardSprite } from '@/components/sprites/CardSprite';
import { HoverBorder } from '@/components/ui/HoverBorder';
import { namespacedIndexes } from '@/lib/utils';
import { RulesetId, rulesets } from '@/lib/defs/prints';
import { useClient } from '@/hooks/useClientStore';
import { triggerSound } from '@/hooks/useAudio';
import { useElementSize, useIsomorphicEffect, useMergedRef } from '@mantine/hooks';

export interface CardSelectionProps {
    cards: CardOrPrint[];
    onSelect?: (idx: number) => void;
    value?: number | null;
    disabled?: boolean;
    choosable?: number[];
    prompt?: boolean;
    padding?: number;
    /** Card raised under a finger while scrubbing the hand (not yet selected). */
    peek?: number | null;
    /** Raise the peeked card downwards, for a hand at the top of the screen. */
    peekDown?: boolean;
    /** Lay the cards out in a wrapping grid instead of one overlapping row. */
    grid?: boolean;
    /** Ruleset to look prints up in, for use outside a game (defaults to the game's). */
    ruleset?: RulesetId;
    /** Draw the hover border on cards (defaults to whether they can be selected). */
    hoverBorder?: boolean;
    className?: string;
    ref?: Ref<HTMLDivElement>;
}
export const CardSelection = memo(function CardSelection({
    cards,
    onSelect,
    value,
    disabled,
    choosable,
    prompt,
    padding = 0,
    peek,
    peekDown,
    grid,
    ruleset,
    hoverBorder = !!onSelect,
    className,
    ref,
}: CardSelectionProps) {
    const clientRuleset = useClient(false, client => client.fight.opts.ruleset);
    const shownRuleset = ruleset ?? clientRuleset!;
    const { prints } = rulesets[shownRuleset];

    const reducedMotion = useReducedMotionConfig();

    const { ref: cardsRef, width } = useElementSize<HTMLDivElement>();
    const setRefs = useMergedRef(cardsRef, ref);

    // Before the first paint, or the cards start out piled up and slide apart
    useIsomorphicEffect(() => {
        const el = cardsRef.current;
        if (el) el.style.setProperty('--c-sel-w', el.clientWidth + 'px');
    }, [cardsRef]);
    useEffect(() => {
        if (!cardsRef.current || !width) return;
        cardsRef.current.style.setProperty('--c-sel-w', width + 'px');
    }, [width, cardsRef]);

    const canChoose = (i: number) => !choosable || choosable.includes(i);
    const onCardClick = (i: number) => {
        if (disabled || !canChoose(i)) return;
        if (onSelect) {
            onSelect(i);
            triggerSound('blip');
        }
    };

    return <div ref={setRefs} className={classNames(styles.cards, className, {
        [styles.disabled]: disabled,
        [styles.prompt]: prompt,
        [styles.grid]: grid,
        [styles.peekDown]: peekDown,
    })} style={{
        '--c-sel-len': `${cards.length}`,
        '--c-sel-pad': `${padding}em`,
    } as CSSProperties}>
        <AnimatePresence initial={false}>
            {[...namespacedIndexes(cards, card => card.print)].map(([card, key], i) => {
                const dxMid = (cards.length - 1)/2 - i;
                return <motion.div
                    key={key}
                    initial={{ width: 0, opacity: 0 }}
                    animate={{ width: 'auto', opacity: 1 }}
                    exit={{ width: 0, opacity: 0 }}
                    // motion only reads reduced motion on mount, which misses cards already in the hand
                    transition={reducedMotion ? { width: { duration: 0 } } : undefined}
                    className={classNames(styles.card, {
                        [styles.selected]: value === i,
                        [styles.peek]: peek === i,
                        [styles.choosable]: choosable && canChoose(i),
                        [styles.unchoosable]: !canChoose(i),
                        [cursors.clickable]: onSelect && !disabled && canChoose(i),
                    })}
                    style={{
                        '--dxm': `${dxMid}`,
                    } as CSSProperties}
                    data-hover-blip={!disabled || null}
                    data-hover-target
                    data-peek={peek === i || null}
                    onClick={() => onCardClick(i)}
                >
                    <CardSprite className={styles.cardSprite} print={prints[card.print]} ruleset={shownRuleset} state={card.state} />
                    {!disabled && hoverBorder && value != i && <HoverBorder color="--ui" />}
                </motion.div>;
            })}
        </AnimatePresence>
    </div>;
});
