const shapes = {
    play: ['X......', 'XXX....', 'XXXXX..', 'XXXXXXX', 'XXXXX..', 'XXX....', 'X......'],
    pause: ['XX...XX', 'XX...XX', 'XX...XX', 'XX...XX', 'XX...XX', 'XX...XX', 'XX...XX'],
    next: ['X....', 'XX...', 'XXX..', 'XXXX.', 'XXX..', 'XX...', 'X....'],
    nextTurn: ['X...X...', 'XX..XX..', 'XXX.XXX.', 'XXXXXXXX', 'XXX.XXX.', 'XX..XX..', 'X...X...'],
    swap: ['..X......', '.XXX.....', 'XXXXX.X..', '..X...X..', '..X...X..', '..X.XXXXX', '.....XXX.', '......X..'],
};
/** Icons at one sprite pixel per game pixel. The margins keep them on whole game pixels when centered in a button (even wide, odd high). */
export function PixelIcon({ name, flip }: { name: keyof typeof shapes, flip?: boolean }) {
    const rows = shapes[name];
    const w = rows[0].length;
    return <svg viewBox={`0 0 ${w} ${rows.length}`} style={{ width: `${w}em`, height: `${rows.length}em`, margin: `0 ${w % 2}em ${1 - rows.length % 2}em 0`, transform: flip ? 'scaleX(-1)' : undefined }} fill="currentColor" shapeRendering="crispEdges" aria-hidden>
        {rows.flatMap((row, y) => [...row].map((c, x) => c === 'X' && <rect key={`${x},${y}`} x={x} y={y} width={1} height={1} />))}
    </svg>;
}
