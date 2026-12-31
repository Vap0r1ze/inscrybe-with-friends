import { FightSide } from '@/lib/engine/Fight';
import styles from './Lives.module.css';
import { Fragment, memo, useContext, useState } from 'react';
import classNames from 'classnames';
import { useFight } from '@/hooks/useClient';
import { Sprite } from '@/components/sprites/Sprite';
import { useBattleSheet } from '@/hooks/useBattleTheme';

import { ForfeitContext } from '../ForfeitContext';
import cursors from '@/styles/cursors.module.css';

export interface LivesProps {
    side: FightSide
}
const candleSpots = [styles.post, styles.rightArm, styles.leftArm];

export const Lives = memo(function Lives({ side }: LivesProps) {
    const sheet = useBattleSheet();
    const fightLives = useFight(fight => fight.opts.lives);
    const deaths = useFight(fight => fight.players[side].deaths);
    const lives = fightLives - deaths;
    const forfeit = useContext(ForfeitContext);
    const onForfeit = side === 'player' ? forfeit : undefined;
    const [firstLives] = useState(lives);

    return <div className={classNames(styles.lives, { [styles.three]: fightLives === 3 })}>
        {fightLives === 3 && <Sprite className={styles.topHolder} sheet={sheet} name="candleHolder3" />}
        <Sprite className={styles.holder} sheet={sheet} name={`candleHolder${Math.min(fightLives, 2)}`} />
        {Array.from({ length: fightLives }, (_, i) => (
            <Fragment key={i}>
                <Sprite
                    className={classNames(styles.candle, candleSpots[i])}
                    sheet={sheet}
                    name={`${i < lives ? 'candle' : 'candleOut'}${i+1}`}
                />
                {i >= lives && i < firstLives && <div className={classNames(styles.smoke, candleSpots[i])}>
                    {Array.from({ length: 6 }, (_, puff) => <i key={puff} style={{ animationDelay: `${puff * 0.2}s` }} />)}
                </div>}
            </Fragment>
        ))}
        {onForfeit && <button
            className={classNames(styles.forfeit, cursors.clickable)}
            data-tooltip="Forfeit"
            aria-label="Forfeit"
            onClick={onForfeit}
        />}
    </div>;
});
