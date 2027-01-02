import styles from '../Board.module.css';
import classNames from 'classnames';
import { Sprite } from '@/components/sprites/Sprite';
import { useFight } from '@/hooks/useClient';
import { useRelocate } from '@/hooks/useRelocate';
import type { FieldPos } from '@/lib/engine/Card';
import type { FightSide } from '@/lib/engine/Fight';
import { Spritesheets } from '@/lib/spritesheets';
import cursors from '@/styles/cursors.module.css';

export function RelocateOverlay({ side }: { side: FightSide }) {
    const field = useFight(fight => fight.field[side]);
    const { req, card, pick, move } = useRelocate();
    if (!req) return null;

    const indexIn = (list: FieldPos[], lane: number) => list.findIndex(pos => pos[0] === side && pos[1] === lane);
    return <div className={styles.targets}>
        {field.map((held, lane) => {
            const own = indexIn(req.cards, lane);
            const space = indexIn(req.spaces, lane);
            const isPicked = card != null && own === card;
            const isTarget = card != null && !isPicked && req.cards[card][0] === side && space >= 0;
            const canChoose = card == null && own >= 0;
            const overlay = canChoose ? 'pinchChoose' : held ? 'pinchSwap' : 'pinch';
            return <div
                key={lane}
                className={classNames(styles.slot, {
                    [cursors.clickable]: isPicked || isTarget || canChoose,
                    [styles.passThrough]: !isPicked && !isTarget && !canChoose,
                })}
                onClick={() => {
                    if (isTarget) move(space);
                    else if (isPicked) pick(null);
                    else if (canChoose) pick(own);
                }}
            >
                {(isTarget || canChoose) && <>
                    <Sprite className={styles.target} sheet={Spritesheets.pickOverlays} name={overlay} />
                    <Sprite className={styles.targetHover} sheet={Spritesheets.pickOverlays} name={`${overlay}Hover`} />
                </>}
                {isPicked && <div className={styles.asker} />}
            </div>;
        })}
    </div>;
}
