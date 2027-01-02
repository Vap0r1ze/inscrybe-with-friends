import styles from '../Board.module.css';
import { useClientProp, useFight } from '@/hooks/useClient';
import { useClientActions } from '@/hooks/useClientActions';
import { useViewOnly } from '@/hooks/useViewOnly';
import type { FightSide } from '@/lib/engine/Fight';
import { useAsker } from './PickPrompt';
import { PickSpace } from './PickSpace';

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
            if (idx < 0) return <PickSpace key={lane} />;
            return <PickSpace key={lane} overlay={overlay} onClick={() => onPick(idx)} />;
        })}
    </div>;
}
