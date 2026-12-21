import { getComputedColor } from '@/lib/utils';
import styles from './HoverBorder.module.css';
import { memo, useCallback, useEffect, useRef } from 'react';
import { triggerSound } from '@/hooks/useAudio';
import { useReducedMotion } from '@/hooks/useSettings';
import classNames from 'classnames';
import { useElementSize } from '@mantine/hooks';

const FPS = 10;
const DEFAULT_DASH = [3, 2];

// One animation loop for every border, running only while some border is animating
// (hovered, or alwaysPlay), instead of a loop per border that never stops.
const animating = new Set<() => void>();
let frameRequest: number | undefined;
let lastFrame = -1;
function tick(time: number) {
    const frame = Math.floor(time / 1e3 * FPS);
    if (frame !== lastFrame) {
        lastFrame = frame;
        animating.forEach(step => step());
    }
    frameRequest = animating.size ? requestAnimationFrame(tick) : undefined;
}
function startAnimating(step: () => void) {
    animating.add(step);
    frameRequest ??= requestAnimationFrame(tick);
}
function stopAnimating(step: () => void) {
    animating.delete(step);
}

export interface HoverBorderProps {
    color?: string;
    lineDash?: number[];
    lineWidth?: number;
    /** Offsets from the parent's padding box: numbers are em, strings are CSS lengths */
    inset?: number;
    top?: number;
    right?: number;
    bottom?: number | string;
    left?: number;
    alwaysPlay?: boolean;
}
export const HoverBorder = memo(function HoverBorder({
    color = '--flow',
    lineDash = DEFAULT_DASH,
    lineWidth = 1,
    top, left, right, bottom, inset,
    alwaysPlay,
}: HoverBorderProps) {
    const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
    const hoveredRef = useRef(false);
    const stepRef = useRef(0);
    // Resolved once per color: reading it every frame forced a style recalc
    const colorRef = useRef<{ css: string, value: string } | null>(null);
    const animationLength = lineDash.reduce((a, b) => a + b, 0);

    const cssColor = color.startsWith('--') ? `var(${color})` : color;

    top ??= inset ?? 0;
    right ??= inset ?? 0;
    bottom ??= inset ?? 0;
    left ??= inset ?? 0;

    const { ref: canvasRef, width, height } = useElementSize();

    const canvasCallback = (canvas: HTMLCanvasElement) => {
        ctxRef.current = canvas.getContext('2d');
        canvasRef.current = canvas;

        return () => {
            canvasRef.current = null;
            ctxRef.current = null;
        };
    };

    const draw = useCallback(() => {
        const ctx = ctxRef.current;
        if (!ctx) return;
        const { width, height } = ctx.canvas;
        if (colorRef.current?.css !== cssColor) {
            colorRef.current = { css: cssColor, value: getComputedColor(ctx.canvas, cssColor) };
        }

        ctx.clearRect(0, 0, width, height);
        ctx.setLineDash(lineDash);
        ctx.lineWidth = lineWidth * 2;
        ctx.strokeStyle = colorRef.current.value;
        ctx.lineDashOffset = animationLength - stepRef.current - 1;
        ctx.strokeRect(0, 0, width, height);
    }, [cssColor, animationLength, lineDash, lineWidth]);

    // Stable for the border's lifetime, so the shared loop always holds the same function
    const drawRef = useRef(draw);
    drawRef.current = draw;
    const lengthRef = useRef(animationLength);
    lengthRef.current = animationLength;
    const alwaysPlayRef = useRef(alwaysPlay);
    alwaysPlayRef.current = alwaysPlay;
    // Reduced motion keeps the border but holds its dashes still
    const reducedMotion = useReducedMotion();
    const reducedMotionRef = useRef(reducedMotion);
    reducedMotionRef.current = reducedMotion;
    const step = useCallback(() => {
        stepRef.current = (stepRef.current + 1) % lengthRef.current;
        drawRef.current();
    }, []);
    const updateAnimating = useCallback(() => {
        if (!reducedMotionRef.current && (alwaysPlayRef.current || hoveredRef.current)) startAnimating(step);
        else stopAnimating(step);
    }, [step]);

    // Size the canvas and draw a still frame, so the border is there the moment it shows
    useEffect(() => {
        if (!canvasRef.current) return;
        // One canvas pixel per game pixel. text-indent is 1em in HoverBorder.module.css: reading
        // font-size instead gives Chrome's 6px minimum font size, not the real em
        const scale = parseFloat(getComputedStyle(canvasRef.current, null).getPropertyValue('text-indent'));
        canvasRef.current.width = width / scale;
        canvasRef.current.height = height / scale;
        draw();
    }, [width, height, canvasRef, draw]);

    useEffect(() => {
        // Already under the pointer when it mounts: no mouseenter will come
        hoveredRef.current = !!ctxRef.current?.canvas.closest('[data-hover-target]')?.matches(':hover');
        updateAnimating();
        return () => stopAnimating(step);
    }, [updateAnimating, step]);

    useEffect(updateAnimating, [alwaysPlay, reducedMotion, updateAnimating]);

    // Touch screens show the border while a finger is down, before any mouseenter arrives
    useEffect(() => {
        const parent = ctxRef.current?.canvas.closest('[data-hover-target]');
        if (!parent) return;
        const onPointerDown = (event: Event) => {
            if ((event as PointerEvent).pointerType !== 'touch') return;
            hoveredRef.current = true;
            updateAnimating();
        };
        parent.addEventListener('pointerdown', onPointerDown);
        return () => parent.removeEventListener('pointerdown', onPointerDown);
    }, [updateAnimating]);

    const onMouseEnter = useCallback(({ target }: Event) => {
        if (!(target instanceof HTMLElement)) return;
        if (target.matches('[data-hover-blip]')) triggerSound('blip');
        hoveredRef.current = true;
        updateAnimating();
    }, [updateAnimating]);
    const onMouseLeave = useCallback(({ target }: Event) => {
        if (!(target instanceof HTMLElement)) return;
        hoveredRef.current = false;
        updateAnimating();
    }, [updateAnimating]);

    useEffect(() => {
        const parent = ctxRef.current?.canvas.closest('[data-hover-target]');
        if (!parent) return;
        parent.addEventListener('mouseenter', onMouseEnter);
        parent.addEventListener('mouseleave', onMouseLeave);
        return () => {
            parent.removeEventListener('mouseenter', onMouseEnter);
            parent.removeEventListener('mouseleave', onMouseLeave);
        };
    }, [onMouseEnter, onMouseLeave]);

    const bottomLength = typeof bottom === 'number' ? `${bottom}em` : bottom;

    return <canvas className={classNames(styles.hover, {
        [styles.hoverControls]: !alwaysPlay,
    })} ref={canvasCallback} style={{
        top: `${top}em`,
        left: `${left}em`,
        width: `calc(100% - ${left + right}em)`,
        height: `calc(100% - ${top}em - (${bottomLength}))`,
    }} />;
});
