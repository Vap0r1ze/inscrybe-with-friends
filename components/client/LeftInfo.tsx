import styles from './LeftInfo.module.css';
import { SpriteButton } from './ui/SpriteButton';
import { Status } from './ui/Status';
import { useClientActions, useClientProp, useFight } from '@/hooks/useClientStore';
import { memo } from 'react';
import { Sprite } from '../sprites/Sprite';
import { useBattleSheet } from '@/hooks/useBattleTheme';
import { triggerSound } from '@/hooks/useAudio';

import { useReplay } from './ReplayContext';
import { Text } from '../ui/Text';
import classNames from 'classnames';

export const LeftInfo = memo(function LeftInfo() {
    const replay = useReplay();
    const turnSide = useFight(fight => fight.turn.side);
    const battleTheme = useBattleSheet();
    const isPlayTurn = useFight(fight => fight.turn.side === 'player' && fight.turn.phase === 'play');
    const [hammering, setHammering] = useClientProp('hammering');
    const { sendAction } = useClientActions();

    const onRing = () => {
        sendAction('bellRing', {});
    };
    const onHammerToggle = () => {
        setHammering(!hammering);
        if (!hammering) triggerSound('select');
    };

    return <div className={styles.left}>
        <Sprite className={styles.bg} sheet={battleTheme} name="boardLeft" />
        <div className={styles.info}>
            <Status side="opposing" />
            {replay ? <div className={styles.names}>
                {(['opposing', 'player'] as const).map(side => <div key={side} className={classNames(styles.name, { [styles.onTurn]: turnSide === side })}>
                    <Text size={12} className={styles.nameText}>{replay.names[side]}</Text>
                    {turnSide === side && <Text>Their turn</Text>}
                </div>)}
            </div> : <>
                <SpriteButton className={styles.button} sheet={battleTheme} name="bell" disabled={!isPlayTurn} onClick={onRing} />
                <SpriteButton className={styles.button} sheet={battleTheme} name="hammer" disabled={!isPlayTurn} selected={hammering} onClick={onHammerToggle} />
            </>}
            <Status side="player" />
        </div>
    </div>;
});
