import styles from '../Board.module.css';
import classNames from 'classnames';
import { Sprite } from '@/components/sprites/Sprite';
import { useClientProp, useFight } from '@/hooks/useClient';
import { useClientActions } from '@/hooks/useClientActions';
import { useViewOnly } from '@/hooks/useViewOnly';
import type { FightSide } from '@/lib/engine/Fight';
import { Spritesheets } from '@/lib/spritesheets';
import cursors from '@/styles/cursors.module.css';
import { useAsker } from './PickPrompt';

export function PickOverlay({ side }: { side: FightSide }) {
    const viewOnly = useViewOnly();
    const asker = useAsker();
    const lanes = useFight(fight => fight.field[side].length);
    const request = useFight(fight => !viewOnly && fight.waitingFor?.side === 'player' ? fight.waitingFor.req : null);
    const [pending] = useClientProp('pending');
    const [, setHammering] = useClientProp('hammering');
    const { sendResponse } = useClientActions();

    if (request?.type !== 'pick' || pending) return null;
    if (!request.targets.some(target => target[0] === side)) return null;

    const onPick = (idx: number) => {
        sendResponse('pick', { idx });
        setHammering(false);
    };
    const overlay = asker?.sigil ?? 'sniper';
    return <div className={styles.targets}>
        {Array.from({ length: lanes }, (_, lane) => {
            const idx = request.targets.findIndex(target => target[0] === side && target[1] === lane);
            return <div
                key={lane}
                className={classNames(styles.slot, cursors.clickable, { [styles.notTarget]: idx < 0 })}
                onClick={() => onPick(idx)}
            >
                <Sprite className={styles.target} sheet={Spritesheets.pickOverlays} name={overlay} />
                <Sprite className={styles.targetHover} sheet={Spritesheets.pickOverlays} name={`${overlay}Hover`} />
            </div>;
        })}
    </div>;
}
