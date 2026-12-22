import styles from './Tooltip.module.css';
import { useEffect, useRef } from 'react';

// In game pixels
const HEIGHT = 14;
const GAP = 4;
/** How far the cursors reach below the pointer, for when there is no room above it. */
const CURSOR_HEIGHT = 16;

/**
 * The one tooltip, for whatever the mouse is over that has `data-tooltip`. It stays above the pointer,
 * since the cursors hang below it. The DOM is updated directly, so moving the mouse renders nothing.
 */
export function Tooltip() {
    const tooltipRef = useRef<HTMLDivElement>(null);
    const labelRef = useRef<HTMLSpanElement>(null);

    useEffect(() => {
        const tooltip = tooltipRef.current;
        const label = labelRef.current;
        if (!tooltip || !label) return;

        let target: Element | null = null;
        let gamePixel = 3;
        let lastColumn = NaN;
        let lastRow = NaN;

        const place = (event: PointerEvent) => {
            // Whole game pixels, so most mouse moves change nothing
            const column = Math.max(1, Math.round(event.clientX / gamePixel) - 2);
            const pointerRow = Math.round(event.clientY / gamePixel);
            const above = pointerRow - GAP - HEIGHT;
            const row = above >= 1 ? above : pointerRow + CURSOR_HEIGHT;
            if (column === lastColumn && row === lastRow) return;
            lastColumn = column;
            lastRow = row;
            // The browser keeps it inside the right edge, so its width never has to be measured here
            tooltip.style.transform = `translate(min(${column * gamePixel}px, 100vw - 100% - ${2 * gamePixel}px), ${row * gamePixel}px)`;
        };

        const updateLabel = () => {
            const text = target?.getAttribute('data-tooltip');
            if (text) label.textContent = text;
            tooltip.classList.toggle(styles.shown, !!text);
        };
        // The text can change under the mouse, like Play turning into Pause
        const observer = new MutationObserver(updateLabel);

        const onMove = (event: PointerEvent) => {
            if (target?.isConnected) place(event);
            else setTarget(null);
        };
        const setTarget = (next: Element | null) => {
            if (next === target) return;
            observer.disconnect();
            // Only listens to mouse moves while it's showing
            if (!target) document.addEventListener('pointermove', onMove, { passive: true });
            if (!next) document.removeEventListener('pointermove', onMove);
            target = next;
            if (next) observer.observe(next, { attributeFilter: ['data-tooltip'] });
            updateLabel();
        };

        const onOver = (event: PointerEvent) => {
            if (event.pointerType !== 'mouse') return;
            const next = event.target instanceof Element ? event.target.closest('[data-tooltip]') : null;
            // From the height, since Chrome never reports a font size under 6px
            if (next && !target) gamePixel = parseFloat(getComputedStyle(tooltip).height) / HEIGHT;
            if (next) place(event);
            setTarget(next);
        };
        const onLeave = () => setTarget(null);

        document.addEventListener('pointerover', onOver, { passive: true });
        document.documentElement.addEventListener('pointerleave', onLeave);
        return () => {
            setTarget(null);
            document.removeEventListener('pointerover', onOver);
            document.documentElement.removeEventListener('pointerleave', onLeave);
        };
    }, []);

    return <div ref={tooltipRef} className={styles.tooltip} aria-hidden>
        <span ref={labelRef} className={styles.label} />
    </div>;
}
