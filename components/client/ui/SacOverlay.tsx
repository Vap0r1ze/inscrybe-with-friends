import styles from '../Board.module.css';
import classNames from 'classnames';
import { Sprite } from '@/components/sprites/Sprite';
import { HoverBorder } from '@/components/ui/HoverBorder';
import type { Card } from '@/lib/engine/Card';
import { Spritesheets } from '@/lib/spritesheets';
import cursors from '@/styles/cursors.module.css';

export interface SacOverlayProps {
    cards: (Card | null)[];
    canSac: boolean[];
    sacs: number[];
    isTouch: boolean;
    onToggle: (lane: number) => void;
}
export function SacOverlay({ cards, canSac, sacs, isTouch, onToggle }: SacOverlayProps) {
    return <div className={styles.sacs}>
        {cards.map((card, i) => (
            <div
                key={i}
                data-hover-target
                className={classNames(styles.slot, {
                    [styles.canSac]: canSac[i],
                    [cursors.sacrifice]: canSac[i],
                    [styles.selected]: sacs.includes(i),
                    [styles.empty]: !card,
                })}
                onClick={() => onToggle(i)}
            >
                <Sprite className={styles.sac} sheet={Spritesheets.cards} name="sac" />
                {canSac[i] && <HoverBorder color="--ui" alwaysPlay={isTouch} />}
            </div>
        ))}
    </div>;
}
