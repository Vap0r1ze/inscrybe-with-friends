import { PointerEvent as ReactPointerEvent, RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

const MOUSE_START_PX = 5;
const TOUCH_STILL_PX = 8;
const TOUCH_HOLD_MS = 180;
const SCROLL_EDGE_PX = 48;
const SCROLL_STEP_PX = 9;

export interface CardDrag {
    id: string;
    from: number | null;
    slot: number | null;
    removing: boolean;
}

interface Grab {
    id: string;
    from: number | null;
    pointerId: number;
    touch: boolean;
    startX: number;
    startY: number;
    x: number;
    y: number;
    gripX: number;
    gripY: number;
    held: boolean;
    dragging: boolean;
}

export interface CardDragOptions {
    deckRef: RefObject<HTMLElement | null>;
    listRef: RefObject<HTMLElement | null>;
    ghostRef: RefObject<HTMLElement | null>;
    count: number;
    onInsert: (id: string, index: number) => void;
    onMove: (from: number, to: number) => void;
    onRemove: (index: number) => void;
}

function contains(element: HTMLElement | null, x: number, y: number) {
    if (!element) return false;
    const { left, right, top, bottom, width } = element.getBoundingClientRect();
    return width > 0 && x >= left && x < right && y >= top && y < bottom;
}

function findSlot(deck: HTMLElement, x: number, y: number, last: number) {
    const cards = deck.querySelectorAll<HTMLElement>('[data-print-cell]');
    if (!cards.length) return 0;
    const first = cards[0].getBoundingClientRect();
    let columns = 1;
    while (columns < cards.length && cards[columns].getBoundingClientRect().top === first.top) columns++;
    const stepX = columns > 1 ? cards[1].getBoundingClientRect().left - first.left : first.width;
    const stepY = columns < cards.length ? cards[columns].getBoundingClientRect().top - first.top : first.height;
    const fits = columns < cards.length ? columns : Math.max(columns, Math.floor((deck.getBoundingClientRect().right - first.left) / stepX));
    const column = Math.min(fits - 1, Math.max(0, Math.floor((x - first.left) / stepX)));
    const row = Math.max(0, Math.floor((y - first.top) / stepY));
    return Math.min(last, row * fits + column);
}

export function useCardDrag(options: CardDragOptions) {
    const latest = useRef(options);
    latest.current = options;
    const [drag, setDrag] = useState<CardDrag | null>(null);
    const stop = useRef<(() => void) | null>(null);
    const active = useRef<Grab | null>(null);

    useEffect(() => {
        const onTouchMove = (event: TouchEvent) => {
            if (active.current?.held && event.cancelable) event.preventDefault();
        };
        window.addEventListener('touchmove', onTouchMove, { passive: false });
        return () => {
            window.removeEventListener('touchmove', onTouchMove);
            stop.current?.();
        };
    }, []);

    const placeGhost = useCallback((ghost: HTMLElement | null, grab: Grab) => {
        const parent = ghost?.offsetParent?.getBoundingClientRect();
        if (!ghost || !parent) return;
        ghost.style.left = `${grab.x - parent.left - grab.gripX * ghost.offsetWidth}px`;
        ghost.style.top = `${grab.y - parent.top - grab.gripY * ghost.offsetHeight}px`;
    }, []);

    useLayoutEffect(() => {
        if (drag && active.current) placeGhost(latest.current.ghostRef.current, active.current);
    }, [drag, placeGhost]);

    const grabCard = useCallback((event: ReactPointerEvent<HTMLElement>, id: string, from: number | null) => {
        const touch = event.pointerType === 'touch';
        if (event.button !== 0 || !event.isPrimary || (touch && from == null)) return;
        stop.current?.();

        const card = event.currentTarget.getBoundingClientRect();
        const grab: Grab = {
            id, from, touch,
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            x: event.clientX,
            y: event.clientY,
            gripX: (event.clientX - card.left) / card.width,
            gripY: (event.clientY - card.top) / card.height,
            held: !touch,
            dragging: false,
        };
        active.current = grab;
        let shown: CardDrag | null = null;
        let frame: number | undefined;
        const hold = touch ? setTimeout(() => { grab.held = true; }, TOUCH_HOLD_MS) : undefined;

        const update = () => {
            const { deckRef, listRef, ghostRef, count } = latest.current;
            const deck = deckRef.current;
            const overDeck = contains(deck, grab.x, grab.y);
            const removing = from != null && contains(listRef.current, grab.x, grab.y);
            const last = from == null ? count : count - 1;
            const slot = deck && overDeck ? findSlot(deck, grab.x, grab.y, last) : removing ? null : from;
            if (!shown || shown.slot !== slot || shown.removing !== removing) {
                shown = { id, from, slot, removing };
                setDrag(shown);
            }
            placeGhost(ghostRef.current, grab);
        };
        const scroll = () => {
            const deck = latest.current.deckRef.current;
            if (deck && contains(deck, grab.x, grab.y)) {
                const { top, bottom } = deck.getBoundingClientRect();
                const before = deck.scrollTop;
                if (grab.y < top + SCROLL_EDGE_PX) deck.scrollTop -= SCROLL_STEP_PX;
                else if (grab.y > bottom - SCROLL_EDGE_PX) deck.scrollTop += SCROLL_STEP_PX;
                if (deck.scrollTop !== before) update();
            }
            frame = requestAnimationFrame(scroll);
        };
        const swallowClick = (event: MouseEvent) => {
            event.preventDefault();
            event.stopPropagation();
        };
        const finish = (drop: boolean, pressed = false) => {
            const result = shown;
            const { dragging } = grab;
            stop.current?.();
            if (!dragging) return;
            window.addEventListener('click', swallowClick, true);
            const release = () => setTimeout(() => window.removeEventListener('click', swallowClick, true));
            if (pressed) window.addEventListener('pointerup', release, { once: true });
            else release();
            if (!drop || !result) return;
            const { onInsert, onMove, onRemove } = latest.current;
            if (from == null) {
                if (result.slot != null) onInsert(id, result.slot);
            } else if (result.removing) onRemove(from);
            else if (result.slot != null && result.slot !== from) onMove(from, result.slot);
        };

        const onPointerMove = (event: PointerEvent) => {
            if (event.pointerId !== grab.pointerId) return;
            grab.x = event.clientX;
            grab.y = event.clientY;
            if (!grab.dragging) {
                const moved = Math.hypot(grab.x - grab.startX, grab.y - grab.startY);
                if (moved <= (touch ? TOUCH_STILL_PX : MOUSE_START_PX)) return;
                if (!grab.held) return stop.current?.();
                grab.dragging = true;
                frame = requestAnimationFrame(scroll);
            }
            update();
        };
        const onPointerUp = (event: PointerEvent) => {
            if (event.pointerId === grab.pointerId) finish(true);
        };
        const onPointerCancel = (event: PointerEvent) => {
            if (event.pointerId === grab.pointerId) finish(false);
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape' && grab.dragging) finish(false, true);
        };
        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', onPointerUp);
        window.addEventListener('pointercancel', onPointerCancel);
        window.addEventListener('keydown', onKeyDown);
        stop.current = () => {
            stop.current = null;
            clearTimeout(hold);
            if (frame != null) cancelAnimationFrame(frame);
            window.removeEventListener('pointermove', onPointerMove);
            window.removeEventListener('pointerup', onPointerUp);
            window.removeEventListener('pointercancel', onPointerCancel);
            window.removeEventListener('keydown', onKeyDown);
            active.current = null;
            setDrag(null);
        };
    }, [placeGhost]);

    return { drag, grabCard };
}
