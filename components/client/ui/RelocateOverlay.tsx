import styles from '../Board.module.css';
import { useFight } from '@/hooks/useClient';
import { useRelocate } from '@/hooks/useRelocate';
import type { FieldPos } from '@/lib/engine/Card';
import type { FightSide } from '@/lib/engine/Fight';
import { PickSpace } from './PickSpace';

export function RelocateOverlay({ side }: { side: FightSide }) {
    const field = useFight(fight => fight.field[side]);
    const { req, card, pick, move } = useRelocate();
    if (!req) return null;

    const indexIn = (list: FieldPos[], lane: number) => list.findIndex(pos => pos[0] === side && pos[1] === lane);
    return <div className={styles.targets}>
        {field.map((held, lane) => {
            const own = indexIn(req.cards, lane);
            const space = indexIn(req.spaces, lane);
            if (card == null) {
                if (own < 0) return <PickSpace key={lane} />;
                return <PickSpace key={lane} overlay="pinchChoose" onClick={() => pick(own)} />;
            }
            if (own === card) return <PickSpace key={lane} onClick={() => pick(null)}><div className={styles.asker} /></PickSpace>;
            if (space < 0 || req.cards[card][0] !== side) return <PickSpace key={lane} />;
            return <PickSpace key={lane} overlay={held ? 'pinchSwap' : 'pinch'} onClick={() => move(space)} />;
        })}
    </div>;
}
