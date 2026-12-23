import styles from './Strips.module.css';
import classNames from 'classnames';
import { memo } from 'react';
import { useFight } from '@/hooks/useClientStore';
import { useBattleSheet } from '@/hooks/useBattleTheme';
import { SpriteBorder } from '@/components/ui/SpriteBorder';
import { Sprite } from '@/components/sprites/Sprite';
import { Spritesheets } from '@/lib/spritesheets';
import { Text } from '@/components/ui/Text';
import { useReplay } from '../ReplayContext';
import { useWatching } from '../WatchContext';
import { Avatar } from '@/components/ui/Avatar';
import { FightSide, getMover } from '@/lib/engine/Fight';
import { Lives } from '../ui/Lives';
import { Status } from '../ui/Status';
import { ScoreDial } from '../ui/ScoreDial';

/** Phone layout: the opponent's lives, status and hand count, on the board's left wood floating in from the right. */
export const OpponentStrip = memo(function OpponentStrip() {
    const sheet = useBattleSheet();
    const replay = useReplay();
    const handSize = useFight(fight => fight.players.opposing.handSize);

    return <section className={styles.strip} aria-label="Opponent">
        <WatchedAvatar side="opposing" />
        <SpriteBorder className={`${styles.panel} ${styles.opposing}`} sheet={sheet} name="boardLeft" slice={[13, 0, 13, 14]}>
            <div className={styles.lives}><Lives side="opposing" /></div>
            <Status className={styles.status} side="opposing" />
            {!replay && <div className={styles.hand} aria-label={`Opponent hand: ${handSize} cards`}>
                <div className={styles.handBack}><Sprite sheet={Spritesheets.cards} name="common_back" /></div>
                <Badge n={handSize} className={styles.handBadge} />
            </div>}
        </SpriteBorder>
    </section>;
});

/** Phone layout: your lives, status and the score dial, on the board's right wood floating in from the left. */
export const PlayerStrip = memo(function PlayerStrip() {
    const sheet = useBattleSheet();
    const points = useFight(fight => fight.points);

    return <section className={styles.strip} aria-label="You">
        <SpriteBorder className={`${styles.panel} ${styles.player}`} sheet={sheet} name="boardRight" slice={[13, 14, 13, 0]}>
            <div className={styles.lives}><Lives side="player" /></div>
            <Status className={styles.status} side="player" />
            <ScoreDial left={points.opposing} right={points.player} />
        </SpriteBorder>
        <WatchedAvatar side="player" />
    </section>;
});

/** Fills the dark end of a strip with whose it is, matching the names in the dock. */
function WatchedAvatar({ side }: { side: FightSide }) {
    const player = useWatching()?.[side];
    const onTurn = useFight(fight => getMover({ fight }) === side);
    if (!player) return null;
    return <div className={classNames(styles.watched, { [styles.onTurn]: onTurn })}>
        <Avatar name={player.name} userId={player.id} size={22} light tooltip />
    </div>;
}

export function Badge({ n, className }: { n: number, className?: string }) {
    return <div className={`${styles.badge} ${className ?? ''}`}><Text>{n}</Text></div>;
}
