import { PointerEvent, useCallback, useEffect, useRef } from 'react';

export const LONG_PRESS_MS = 450;
const MOVE_TOLERANCE_PX = 8;

let suppressUntil = 0;
let suppressInstalled = false;
/** After a long press fires, the click and context menu the browser sends next must not count as a tap. */
function installSuppressor() {
    if (suppressInstalled || typeof window === 'undefined') return;
    suppressInstalled = true;
    const swallow = (event: Event) => {
        if (performance.now() < suppressUntil) {
            event.preventDefault();
            event.stopPropagation();
        }
    };
    window.addEventListener('click', swallow, true);
    window.addEventListener('contextmenu', swallow, true);
}

/**
 * Touch stand-in for right-click: holding a finger still for LONG_PRESS_MS calls `onLongPress`.
 * Moving more than a few pixels cancels it, so dragging (scrubbing the hand) still works.
 * Mouse and pen keep using the real context menu.
 */
export function useLongPress(onLongPress: () => void) {
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const start = useRef<[number, number] | null>(null);

    useEffect(installSuppressor, []);

    const cancel = useCallback(() => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
        start.current = null;
    }, []);

    useEffect(() => cancel, [cancel]);

    const onPointerDown = useCallback((event: PointerEvent) => {
        if (event.pointerType !== 'touch') return;
        cancel();
        start.current = [event.clientX, event.clientY];
        timer.current = setTimeout(() => {
            timer.current = null;
            start.current = null;
            suppressUntil = performance.now() + 600;
            onLongPress();
        }, LONG_PRESS_MS);
    }, [cancel, onLongPress]);

    const onPointerMove = useCallback((event: PointerEvent) => {
        if (!start.current) return;
        const [x, y] = start.current;
        if (Math.hypot(event.clientX - x, event.clientY - y) > MOVE_TOLERANCE_PX) cancel();
    }, [cancel]);

    return {
        onPointerDown,
        onPointerMove,
        onPointerUp: cancel,
        onPointerCancel: cancel,
    };
}
