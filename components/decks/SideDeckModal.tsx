import styles from '@/pages/play/edit-decks.module.css';
import { useMemo, useState } from 'react';
import classNames from 'classnames';
import { CardSprite } from '@/components/sprites/CardSprite';
import { rangeSheet } from '@/components/inputs/Range';
import { Sprite } from '@/components/sprites/Sprite';
import { CardSelection } from '@/components/client/animations/CardSelection';
import { useCardScrub } from '@/hooks/useCardScrub';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/inputs/Button';
import { Modal } from '@/components/ui/Modal';
import { RulesetId, rulesets } from '@/lib/defs/prints';
import { CardOrPrint, SideDeck, sortSideDeck } from '@/lib/engine/Card';

export interface SideDeckModalProps {
    name: string;
    drafted: SideDeck | null;
    cards: string[];
    ruleset: RulesetId;
    onDone: (ids: string[]) => void;
    onClose: () => void;
}
export function SideDeckModal({ name, drafted, cards, ruleset, onDone, onClose }: SideDeckModalProps) {
    if (drafted) return <SideDraftModal sideDeck={drafted} cards={cards} ruleset={ruleset} onDone={onDone} onClose={onClose} />;
    return <SidePreviewModal name={name} cards={cards} ruleset={ruleset} onClose={onClose} />;
}

function SidePreviewModal({ name, cards, ruleset, onClose }: Pick<SideDeckModalProps, 'name' | 'cards' | 'ruleset' | 'onClose'>) {
    const spread = useMemo(() => cards.map(print => ({ print })), [cards]);
    return <Modal title={`Side Deck: ${name}`} className={styles.sidePreview} onClose={onClose}>
        <SideSpread cards={spread} ruleset={ruleset} />
        <Button className={styles.previewClose} onClick={onClose}>
            <Text size={12}>Close</Text>
        </Button>
    </Modal>;
}

interface SideDraftModalProps extends Omit<SideDeckModalProps, 'name' | 'drafted'> {
    sideDeck: SideDeck;
}
/** Picks how many of each card in its pool a side deck has. Nothing changes until it's full and Done is pressed. */
function SideDraftModal({ sideDeck: { name, size, pool }, cards, ruleset, onDone, onClose }: SideDraftModalProps) {
    const [ids, setIds] = useState(() => sortSideDeck(pool, cards));
    const spread = useMemo(() => ids.map(print => ({ print })), [ids]);
    const { prints } = rulesets[ruleset];
    const isFull = ids.length >= size;
    const add = (id: string) => setIds(ids => sortSideDeck(pool, [...ids, id]));
    const remove = (id: string) => setIds(ids => ids.filter((_, i) => i !== ids.indexOf(id)));

    return <Modal title={`Side Deck: ${name}`} className={styles.sidePreview} onClose={onClose}>
        <SideSpread cards={spread} ruleset={ruleset} />
        <div className={styles.sideCount} role="status">
            <Text size={12} className={classNames({ [styles.failed]: !isFull })}>{ids.length} of {size} cards</Text>
        </div>
        <div className={styles.sidePool}>
            {pool.map(id => {
                const count = ids.filter(other => other === id).length;
                return <div key={id} className={styles.sidePick}>
                    <CardSprite print={prints[id]} ruleset={ruleset} />
                    <div className={styles.sideStepper}>
                        <Button className={styles.sideStep} title={`Remove ${prints[id].name}`} disabled={!count} onClick={() => remove(id)}>
                            <Sprite className={styles.sideStepIcon} sheet={rangeSheet} name="decr" />
                        </Button>
                        <Text size={12}>{count}</Text>
                        <Button className={styles.sideStep} title={`Add ${prints[id].name}`} disabled={isFull} onClick={() => add(id)}>
                            <Sprite className={styles.sideStepIcon} sheet={rangeSheet} name="incr" />
                        </Button>
                    </div>
                </div>;
            })}
        </div>
        <div className={styles.sideActions}>
            <Button className={styles.previewClose} onClick={onClose}><Text size={12}>Cancel</Text></Button>
            <Button className={classNames(styles.previewClose, styles.sideDone)} border="--ui" disabled={!isFull} onClick={() => { onDone(ids); onClose(); }}>
                <Text size={12}>Done</Text>
            </Button>
        </div>
    </Modal>;
}

const SIDE_SPREAD_PADDING = 20;
/** The side deck laid out like the hand: hover (or touch and drag, on phones) to look through it. */
function SideSpread({ cards, ruleset }: { cards: CardOrPrint[], ruleset: RulesetId }) {
    const scrubber = useCardScrub({ count: cards.length, padding: SIDE_SPREAD_PADDING });
    return <div className={styles.sideSpread} {...scrubber.handlers}>
        <CardSelection ref={scrubber.ref} cards={cards} padding={SIDE_SPREAD_PADDING} peek={scrubber.peek} ruleset={ruleset} hoverBorder />
    </div>;
}
