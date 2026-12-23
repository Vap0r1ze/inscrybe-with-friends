import styles from './Projectiles.module.css';
import { useAnimate } from 'motion/react';
import { useClientProp } from '@/hooks/useClientStore';
import { useEffect } from 'react';
import { FightSide } from '@/lib/engine/Fight';
import { ROW_PITCH_EM, eventSeconds, rowIndex } from './timing';

/** The projectile's slot sits on your row; rows above it are further up. */
const rowY = (side: FightSide) => `${(rowIndex(side) - rowIndex('player')) * ROW_PITCH_EM}em`;

export function Projectiles() {
    const [animation] = useClientProp('animating');
    const [scope, animate] = useAnimate<HTMLDivElement>();

    useEffect(() => {
        const el = scope.current;
        if (!el) return;

        if (animation?.event.type === 'shoot') {
            const [fromSide, fromLane] = animation.event.from;
            const [toSide, toLane] = animation.event.to;

            const controls = animate(el, {
                opacity: [0, 1, 1, 1, 1, 1, 0],
                x: [`${fromLane * 100}%`, `${toLane * 100}%`],
                y: [rowY(fromSide), rowY(toSide)],
            }, { duration: eventSeconds('shoot'), ease: 'linear' });
            return () => controls.complete();
        } else {
            el.style.opacity = '0';
        }
    }, [animate, animation, scope]);

    return <div ref={scope} className={styles.slot}>
        <div className={styles.projectile} />
    </div>;
}
