import { Number } from '@/components/sprites/Number';
import styles from './Scale.module.css';
import { CSSProperties } from 'react';

/** `[y, height, width]` in game pixels. */
type Bar = [number, number, number];

const rect = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}z`;
/** Bars stacked around the middle of a part this wide. */
const centered = (partWidth: number, bars: Bar[]) => bars.map(([y, h, w]) => rect((partWidth - w) / 2, y, w, h)).join('');
const range = (start: number, end: number) => Array.from({ length: end - start }, (_, i) => start + i);

/** Each part is a dark silhouette with a light fill on top. */
interface Part {
    size: [number, number];
    outline: string;
    fill: string;
}

const ticks = range(0, 11).map(i => 2 + i * 9);
const RULER: Part = {
    size: [95, 8],
    outline: rect(2, 3, 91, 4)
        + ticks.map(x => rect(x, 1, 1, 2)).join('')
        + ticks.slice(1).map(x => rect(x - 1, 2, 1, 1)).join('')
        + ticks.slice(0, -1).map(x => rect(x + 1, 2, 1, 1)).join(''),
    fill: ticks.slice(0, -1).map(x => rect(x + 1, 4, 8, 1) + rect(x + 1, 3, 1, 1) + rect(x + 8, 3, 1, 1)).join(''),
};

const MARKER: Part = {
    size: [9, 7],
    outline: centered(9, [[0, 5, 5], [1, 3, 7], [5, 1, 3], [6, 1, 1]]),
    fill: centered(9, [[1, 1, 5], [2, 1, 3], [3, 1, 1]]),
};

/** How far along the beam each 1 pixel step comes, by how many points it tips (about 3 degrees a point). */
const BEAM_STEPS = [Infinity, 19, 9, 6, 5, 4];
/** The beam tips in whole pixel steps, since rotating it would take it off the pixel grid. */
function beam(points: number): Part {
    const columns = range(-25, 26).map(dx => ({
        x: dx + 25,
        y: Math.sign(dx * points) * Math.round(Math.abs(dx) / BEAM_STEPS[Math.abs(points)]),
        end: Math.abs(dx) === 25,
    }));
    return {
        size: [51, 5],
        outline: columns.map(({ x, y, end }) => end ? rect(x, y + 1, 1, 3) : rect(x, y, 1, 5)).join(''),
        fill: columns.map(({ x, y, end }) => end ? '' : rect(x, y + 1, 1, 2)).join(''),
    };
}

// The two strings step 1 pixel outward every 3 rows
const strings = range(8, 34).map(y => ({ y, x: 10 - Math.floor((y - 7) / 3), w: (y - 7) % 3 ? 3 : 4 }));
const BOWL: Part = {
    size: [26, 40],
    outline: centered(26, [[0, 8, 6], [1, 6, 8], [34, 4, 24], [35, 2, 26], [38, 1, 22], [39, 1, 20]])
        + strings.map(({ x, y, w }) => rect(x, y, w, 1) + rect(26 - x - w, y, w, 1)).join(''),
    fill: centered(26, [[1, 5, 4], [2, 3, 6], [35, 1, 24], [36, 1, 22], [37, 1, 20]])
        + strings.map(({ x, y }) => rect(x + 1, y, 1, 1) + rect(24 - x, y, 1, 1)).join(''),
};

const BASE: Part = {
    size: [24, 63],
    outline: centered(24, [
        [1, 11, 4], [2, 9, 6], [3, 7, 8], [4, 5, 10],
        [13, 42, 4],
        [56, 1, 10], [57, 1, 14], [58, 1, 18], [59, 1, 22], [60, 3, 24],
    ]),
    fill: centered(24, [
        [2, 8, 4], [3, 6, 6], [4, 4, 8],
        [14, 39, 2],
        [57, 1, 10], [58, 1, 14], [59, 1, 18], [60, 1, 22],
    ]),
};

function ScalePart({ part: { size: [w, h], outline, fill }, className }: { part: Part; className?: string }) {
    return <svg className={className} viewBox={`0 0 ${w} ${h}`} style={{ display: 'block', overflow: 'visible', width: `${w}em`, height: `${h}em` }} aria-hidden>
        <path d={outline} fill="var(--flow)" />
        <path d={fill} fill="var(--ui)" />
    </svg>;
}

export interface ScaleProps {
    left: number;
    right: number;
}
export function Scale({ left, right }: ScaleProps) {
    const points = Math.min(5, Math.max(-5, right - left));

    return (
        <div className={styles.scale} style={{ '--points': points } as CSSProperties}>
            <div className={styles.bowlLeft}>
                <ScalePart part={BOWL} />
                <Number className={styles.points} x n={left} />
            </div>
            <div className={styles.bowlRight}>
                <ScalePart part={BOWL} />
                <Number className={styles.points} x n={right} />
            </div>
            <ScalePart className={styles.beam} part={beam(points)} />
            <ScalePart className={styles.marker} part={MARKER} />
            <ScalePart part={RULER} />
            <ScalePart className={styles.base} part={BASE} />
        </div>
    );
}
