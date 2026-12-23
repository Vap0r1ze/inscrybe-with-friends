import styles from './PlayerPlates.module.css';
import classNames from 'classnames';
import { useFight } from '@/hooks/useClientStore';
import { FightSide, getMover } from '@/lib/engine/Fight';
import { Avatar } from '@/components/ui/Avatar';
import { Text } from '@/components/ui/Text';
import { useWatching } from '../WatchContext';

/** Names whoever is on one side of a watched game, lit up on their turn. */
export function PlayerPlate({ side, className }: { side: FightSide, className?: string }) {
    const player = useWatching()?.[side];
    const onTurn = useFight(fight => getMover({ fight }) === side);
    if (!player) return null;

    return <div className={classNames(styles.plate, className, { [styles.onTurn]: onTurn })}>
        <Avatar name={player.name} userId={player.id} light={!onTurn} tooltip={false} />
        <div className={styles.text}>
            <Text size={12} className={styles.name}>{player.name}</Text>
            {onTurn && <Text className={styles.turn}>Their turn</Text>}
        </div>
    </div>;
}

/** Both players, in the order they sit at the board. */
export function PlayerPlates({ className }: { className?: string }) {
    return <div className={classNames(styles.plates, className)}>
        <PlayerPlate side="opposing" />
        <PlayerPlate side="player" />
    </div>;
}
