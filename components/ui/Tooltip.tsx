import styles from './Tooltip.module.css';
import { useEffect, useRef } from 'react';

// In game pixels
const HEIGHT = 14;
const GAP = 4;
/** The border and padding on both sides of the text. */
const SIDES = 8;
/** The blank font pixel after every letter, which the last one leaves on the right. */
const LETTER_GAP = 9 / 16;
const SCREEN_MARGIN = 2;
/** How far the cursors reach below the pointer, for when there is no room above the target. */
const CURSOR_HEIGHT = 16;

/** Few and far apart on purpose: the steps look the same at a low frame rate. */
const STEP_MS = 40;
const MOVE_STEPS = 5;
const SCRAMBLE_STEPS = 9;
const SCRAMBLE_LETTERS = 'ABCDEFGHKMNRSTUVXYZabdeghknopqrsuvxyz';
/** Long enough to cross the space between two buttons without the tooltip closing. */
const HIDE_DELAY_MS = 120;

type Box = { column: number, row: number, width: number };

const isMotionReduced = () => document.documentElement.hasAttribute('data-reduced-motion');

/** The first `settled` letters of the text, then random ones. */
function scramble(text: string, settled: number) {
    const rest = text.slice(settled).replace(/\S/g, () => (
        SCRAMBLE_LETTERS[Math.floor(Math.random() * SCRAMBLE_LETTERS.length)]
    ));
    return text.slice(0, settled) + rest;
}

/**
 * The one tooltip, for whatever the mouse is over that has `data-tooltip`. It sits above the target, since
 * the cursors hang below the pointer, and steps along the pixel grid to the next target. The DOM is updated
 * directly, so it renders nothing.
 */
export function Tooltip() {
    const tooltipRef = useRef<HTMLDivElement>(null);
    const labelRef = useRef<HTMLSpanElement>(null);

    useEffect(() => {
        const tooltip = tooltipRef.current;
        const label = labelRef.current;
        if (!tooltip || !label) return;

        let target: Element | null = null;
        let text = '';
        let gamePixel = 3;
        /** Where it is now, or null while hidden. */
        let box: Box | null = null;
        let stepTimer: number | undefined;
        let hideTimer: number | undefined;

        const draw = (next: Box) => {
            box = next;
            tooltip.style.width = `${next.width * gamePixel}px`;
            tooltip.style.transform = `translate(${next.column * gamePixel}px, ${next.row * gamePixel}px)`;
        };

        /** Leaves the label holding the final text, which is what gets measured. */
        const measure = (element: Element): Box => {
            label.textContent = text;
            // From the height, since Chrome never reports a font size under 6px
            gamePixel = parseFloat(getComputedStyle(tooltip).height) / HEIGHT;
            const rect = element.getBoundingClientRect();
            const width = Math.round(label.getBoundingClientRect().width / gamePixel - LETTER_GAP) + SIDES;
            const center = (rect.left + rect.right) / 2 / gamePixel;
            const lastColumn = Math.floor(window.innerWidth / gamePixel) - width - SCREEN_MARGIN;
            const above = Math.round(rect.top / gamePixel) - GAP - HEIGHT;
            return {
                column: Math.max(SCREEN_MARGIN, Math.min(lastColumn, Math.round(center - width / 2))),
                row: above >= 1 ? above : Math.round(rect.bottom / gamePixel) + CURSOR_HEIGHT,
                width,
            };
        };

        const hide = () => {
            clearTimeout(hideTimer);
            clearInterval(stepTimer);
            observer.disconnect();
            window.removeEventListener('scroll', jump, true);
            window.removeEventListener('resize', jump);
            tooltip.classList.remove(styles.shown);
            target = null;
            box = null;
        };

        /** Straight to the target, without steps. */
        const jump = () => {
            if (!target?.isConnected) return hide();
            clearInterval(stepTimer);
            draw(measure(target));
        };

        const update = () => {
            text = target?.getAttribute('data-tooltip') ?? '';
            if (!target || !text) return hide();
            if (!box || isMotionReduced()) return jump();

            clearInterval(stepTimer);
            const from = box;
            const to = measure(target);
            let step = 0;
            const advance = () => {
                step++;
                const eased = 1 - (1 - Math.min(1, step / MOVE_STEPS)) ** 2;
                const between = (a: number, b: number) => Math.round(a + (b - a) * eased);
                draw({
                    column: between(from.column, to.column),
                    row: between(from.row, to.row),
                    width: between(from.width, to.width),
                });
                label.textContent = scramble(text, Math.floor(text.length * step / SCRAMBLE_STEPS));
                if (step >= SCRAMBLE_STEPS) clearInterval(stepTimer);
            };
            advance();
            stepTimer = window.setInterval(advance, STEP_MS);
        };
        // The text can change under the mouse, like Play turning into Pause
        const observer = new MutationObserver(update);

        const onOver = (event: PointerEvent) => {
            if (event.pointerType !== 'mouse') return;
            const next = event.target instanceof Element ? event.target.closest('[data-tooltip]') : null;
            clearTimeout(hideTimer);
            if (!next) {
                if (target) hideTimer = window.setTimeout(hide, HIDE_DELAY_MS);
                return;
            }
            if (next === target) return;
            observer.disconnect();
            observer.observe(next, { attributeFilter: ['data-tooltip'] });
            if (!target) {
                window.addEventListener('scroll', jump, { capture: true, passive: true });
                window.addEventListener('resize', jump);
            }
            target = next;
            update();
            if (target) tooltip.classList.add(styles.shown);
        };

        document.addEventListener('pointerover', onOver, { passive: true });
        document.documentElement.addEventListener('pointerleave', hide);
        return () => {
            hide();
            document.removeEventListener('pointerover', onOver);
            document.documentElement.removeEventListener('pointerleave', hide);
        };
    }, []);

    return <div ref={tooltipRef} className={styles.tooltip} aria-hidden>
        <span ref={labelRef} className={styles.label} />
    </div>;
}
