import styles from './LeftInfo.module.css';
import { SpriteButton } from './ui/SpriteButton';
import { Status } from './ui/Status';
import { useFight } from '@/hooks/useClient';
import { useTurnButtons } from '@/hooks/useTurnButtons';
import { memo } from 'react';
import { Sprite } from '../sprites/Sprite';
import { useBattleSheet } from '@/hooks/useBattleTheme';

import { useReplay } from './ReplayContext';
import { useWatching } from './WatchContext';
import { PlayerPlates } from './ui/PlayerPlates';
import { Text } from '../ui/Text';
import classNames from 'classnames';

export const LeftInfo = memo(function LeftInfo() {
    const replay = useReplay();
    const watching = useWatching();
    const turnSide = useFight(fight => fight.turn.side);
    const battleTheme = useBattleSheet();
    const { enabled, canHammer, hammering, ringBell, toggleHammer } = useTurnButtons();

    return <div className={styles.left}>
        <Sprite className={styles.bg} sheet={battleTheme} name="boardLeft" />
        <div className={styles.info}>
            <Status side="opposing" />
            {replay ? <div className={styles.names}>
                {(['opposing', 'player'] as const).map(side => <div key={side} className={classNames(styles.name, { [styles.onTurn]: turnSide === side })}>
                    <Text size={12} className={styles.nameText}>{replay.names[side]}</Text>
                    {turnSide === side && <Text>Their turn</Text>}
                </div>)}
            </div> : watching ? <PlayerPlates className={styles.plates} /> : <>
                <SpriteButton className={styles.button} sheet={battleTheme} name="bell" hotkey="Space" disabled={!enabled} onClick={ringBell} />
                <SpriteButton className={styles.button} sheet={battleTheme} name="hammer" disabled={!canHammer} selected={hammering} onClick={toggleHammer} />
            </>}
            <Status side="player" />
        </div>
    </div>;
});
