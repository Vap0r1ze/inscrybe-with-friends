import { PointerEvent, useCallback, useRef, useState } from 'react';
import { triggerSound } from './useAudio';
import { LONG_PRESS_MS } from './useLongPress';

/** A finger that drifts less than this before LONG_PRESS_MS is still a long press (as in useLongPress). */
const STILL_PX = 8;

export interface CardScrubOptions {
    /** Cards in the spread. */
    count: number;
    /** The CardSelection's `padding`, in game px. */
    padding: number;
    enabled?: boolean;
    /** The finger let go over card `index`; `moved` is whether it slid across cards first. */
    onPick?: (index: number, moved: boolean) => void;
}

/**
 * Phones: touch a CardSelection spread and drag across it to raise the card under the finger.
 * Put `handlers` on an element around the spread, `ref` on the CardSelection, and pass `peek` to it.
 * The browser keeps a touch pointer captured to the element it started on, so moves keep bubbling here
 * (and to the card's own long-press handler) even off the spread.
 */
export function useCardScrub({ count, padding, enabled = true, onPick }: CardScrubOptions) {
    const ref = useRef<HTMLDivElement>(null);
    const scrub = useRef<{ id: number, start: number, x: number, y: number, moved: boolean, still: boolean, time: number } | null>(null);
    const [peek, setPeek] = useState<number | null>(null);
    // The scrub already handled the touch; the click the browser sends after it must not act again.
    const touchHandledAt = useRef(0);
    const justScrubbed = useCallback(() => performance.now() - touchHandledAt.current < 600, []);

    // Index from the spread's resting layout (centered row, each card nudged by dxMid * overlap),
    // not live rects, which the raised card and enter/exit animations distort.
    const cardAt = (x: number) => {
        const container = ref.current;
        const n = count;
        if (!container || !n) return null;
        const rect = container.getBoundingClientRect();
        // offsetWidth ignores transforms; the widest child skips cards still growing in or shrinking out.
        const cardW = Math.max(0, ...Array.from(container.children, el => (el as HTMLElement).offsetWidth));
        if (!cardW) return null;
        const pad = padding * cardW / 44;
        const overlap = n > 1 ? Math.max(0, (cardW * n - rect.width + pad) / (n - 1)) : 0;
        const step = cardW - overlap;
        const total = cardW + step * (n - 1);
        const left0 = rect.left + (rect.width - total) / 2;
        return Math.min(n - 1, Math.max(0, Math.floor((x - left0) / step)));
    };
    const onPointerDown = (event: PointerEvent<HTMLElement>) => {
        if (event.pointerType !== 'touch' || !enabled || !count) return;
        const i = cardAt(event.clientX);
        if (i == null) return;
        scrub.current = { id: event.pointerId, start: i, x: event.clientX, y: event.clientY, moved: false, still: true, time: performance.now() };
        setPeek(i);
    };
    const onPointerMove = (event: PointerEvent<HTMLElement>) => {
        const s = scrub.current;
        if (!s || s.id !== event.pointerId) return;
        if (Math.hypot(event.clientX - s.x, event.clientY - s.y) > STILL_PX) s.still = false;
        const i = cardAt(event.clientX);
        if (i != null && i !== peek) {
            s.moved = true;
            setPeek(i);
            triggerSound('blip');
        }
    };
    const onPointerUp = (event: PointerEvent<HTMLElement>) => {
        const s = scrub.current;
        if (!s || s.id !== event.pointerId) return;
        scrub.current = null;
        setPeek(null);
        touchHandledAt.current = performance.now();
        // A held, still finger is a long press (the rulebook), not a pick.
        if (s.still && performance.now() - s.time >= LONG_PRESS_MS) return;
        onPick?.(cardAt(event.clientX) ?? s.start, s.moved);
    };
    const onCancel = (event: PointerEvent<HTMLElement>) => {
        if (scrub.current?.id !== event.pointerId) return;
        scrub.current = null;
        setPeek(null);
    };

    return {
        ref,
        peek,
        justScrubbed,
        handlers: {
            onPointerDown,
            onPointerMove,
            onPointerUp,
            onPointerCancel: onCancel,
            onLostPointerCapture: onCancel,
        },
    };
}
