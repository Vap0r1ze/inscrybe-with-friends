import styles from './ScoreDial.module.css';
import { Number } from '@/components/sprites/Number';
import { memo, useMemo } from 'react';

const CX = 22, CY = 22, R = 19;

/** Pixels of the dial: an arc with 11 ticks and a needle at -5..5, outlined 1px plus 1px extra below. */
function dialPixels(points: number) {
    const fill = new Map<string, [number, number]>();
    const put = (x: number, y: number) => fill.set(`${x},${y}`, [x, y]);
    const angle = (v: number) => (5 - v) / 10 * Math.PI;

    for (let y = 0; y <= CY; y++) for (let x = 0; x <= CX * 2; x++) {
        const dist = Math.hypot(x - CX, y - CY);
        if (dist >= R - 1.5 && dist < R + 0.5) put(x, y);
    }
    for (let v = -5; v <= 5; v++) {
        const a = angle(v);
        for (const r of v === 0 ? [R - 4, R - 3, R - 2] : [R - 3, R - 2]) {
            put(Math.round(CX + Math.cos(a) * r), Math.round(CY - Math.sin(a) * r));
        }
    }
    const needle = angle(points);
    for (let t = 0; t <= R - 6; t += 0.5) {
        put(Math.round(CX + Math.cos(needle) * t), Math.round(CY - Math.sin(needle) * t));
    }
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) put(CX + dx, CY + dy);

    const outline = new Map<string, [number, number]>();
    for (const [x, y] of fill.values()) {
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 2; dy++) {
            const key = `${x + dx},${y + dy}`;
            if (!fill.has(key)) outline.set(key, [x + dx, y + dy]);
        }
    }
    return { fill: [...fill.values()], outline: [...outline.values()] };
}

export interface ScoreDialProps {
    left: number;
    right: number;
}
/** Phone stand-in for the Scale: a pixel dial whose needle leans toward whoever is ahead. */
export const ScoreDial = memo(function ScoreDial({ left, right }: ScoreDialProps) {
    const points = Math.min(5, Math.max(-5, right - left));
    const { fill, outline } = useMemo(() => dialPixels(points), [points]);

    return <div className={styles.dial} role="img" aria-label={`Scale: opponent ${left}, you ${right}`}>
        <svg className={styles.svg} viewBox="0 0 46 27" shapeRendering="crispEdges">
            {outline.map(([x, y]) => <rect key={`o${x},${y}`} x={x} y={y} width={1} height={1} className={styles.outline} />)}
            {fill.map(([x, y]) => <rect key={`f${x},${y}`} x={x} y={y} width={1} height={1} className={styles.fill} />)}
        </svg>
        <Number className={styles.left} n={left} border />
        <Number className={styles.right} n={right} border />
    </div>;
});
