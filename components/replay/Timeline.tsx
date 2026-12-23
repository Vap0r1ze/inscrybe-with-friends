import styles from './Timeline.module.css';
import classNames from 'classnames';
import { PointerEvent, useRef } from 'react';
import { FightSide } from '@/lib/engine/Fight';
import { Sprite } from '@/components/sprites/Sprite';
import { useBattleSheet } from '@/hooks/useBattleTheme';
import type { Replay } from '@/lib/engine/replay';

const HALF = 14;

/** The whole game, one column per move: turns as bands, the scale's lead as bars toward whoever is ahead, and lost candles. */
export function Timeline({ replay, at, below, onScrub, onScrubEnd }: {
    replay: Replay;
    at: number;
    /** Whose lead points down: the side drawn at the bottom of the board. */
    below: FightSide;
    onScrub: (at: number) => void;
    onScrubEnd: () => void;
}) {
    const ref = useRef<HTMLDivElement>(null);
    const sheet = useBattleSheet();
    const total = replay.steps.length;
    const pct = (n: number) => `${n / Math.max(1, total) * 100}%`;

    const scrub = (e: PointerEvent) => {
        const box = ref.current!.getBoundingClientRect();
        onScrub(Math.max(0, Math.min(total, Math.round((e.clientX - box.left) / box.width * total))));
    };

    return <div
        ref={ref}
        className={styles.track}
        role="slider"
        tabIndex={0}
        aria-label="Move"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={at}
        onPointerDown={e => {
            e.currentTarget.setPointerCapture(e.pointerId);
            scrub(e);
        }}
        onPointerMove={e => e.currentTarget.hasPointerCapture(e.pointerId) && scrub(e)}
        onPointerUp={onScrubEnd}
        onPointerCancel={onScrubEnd}
    >
        {replay.turns.map((turn, i) => <div
            key={i}
            className={classNames(styles.turn, turn.side === below ? styles.bottom : styles.top)}
            style={{ left: pct(turn.from), width: pct(turn.to - turn.from) }}
        />)}
        <svg className={styles.leads} viewBox={`0 0 ${total} ${HALF * 2}`} preserveAspectRatio="none" shapeRendering="crispEdges" aria-hidden>
            {replay.steps.map((step, i) => {
                const lead = below === 'player' ? step.lead : -step.lead;
                const h = Math.min(5, Math.abs(lead)) * 2;
                if (!h) return null;
                return <rect key={i} className={lead > 0 ? styles.leadBottom : styles.leadTop} x={i} width={1} y={lead > 0 ? HALF : HALF - h} height={h} />;
            })}
        </svg>
        <div className={styles.middle} />
        <div className={styles.unplayed} style={{ left: pct(at) }} />
        {replay.steps.map((step, i) => step.lifeLost && <div
            key={i}
            className={classNames(styles.candle, step.lifeLost === below ? styles.bottom : styles.top)}
            style={{ left: pct(i + 1) }}
        ><div className={styles.candleTile}><Sprite sheet={sheet} name="candleOut1" /></div></div>)}
        <div className={styles.head} style={{ left: pct(at) }} />
    </div>;
}
