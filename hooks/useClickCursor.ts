import { useEffect } from 'react';

/** How long the tap in cursors.module.css lasts. */
const TAP_MS = 450;

/** Marks <html> for a moment after each mouse click, so the clickable cursor plays its tap once. */
export function useClickCursor() {
    useEffect(() => {
        const root = document.documentElement;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const onPointerDown = (event: PointerEvent) => {
            if (event.pointerType !== 'mouse' || event.button !== 0) return;
            if (root.hasAttribute('data-clicked')) {
                // Clicked again before the last tap ended: the browser has to see it stop to start it over
                root.removeAttribute('data-clicked');
                void root.offsetWidth;
            }
            root.setAttribute('data-clicked', '');
            clearTimeout(timer);
            timer = setTimeout(() => root.removeAttribute('data-clicked'), TAP_MS);
        };
        // Capture: modals stop clicks from reaching the document
        document.addEventListener('pointerdown', onPointerDown, true);
        return () => {
            document.removeEventListener('pointerdown', onPointerDown, true);
            clearTimeout(timer);
            root.removeAttribute('data-clicked');
        };
    }, []);
}
