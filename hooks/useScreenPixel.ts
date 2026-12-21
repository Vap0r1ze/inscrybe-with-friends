import { useEffect } from 'react';

/** Keeps the CSS variable --screen-px at the size of one physical screen pixel, for snapping sizes to the screen's grid. */
export function useScreenPixel() {
    useEffect(() => {
        let query: MediaQueryList;
        const update = () => {
            query?.removeEventListener('change', update);
            const ratio = window.devicePixelRatio;
            // A hair over, so a border a whole number of screen pixels wide never rounds down to one less
            document.documentElement.style.setProperty('--screen-px', `${1 / ratio + 0.00001}px`);
            // Fires on browser zoom or a move to another screen
            query = window.matchMedia(`(resolution: ${ratio}dppx)`);
            query.addEventListener('change', update);
        };
        update();
        return () => query.removeEventListener('change', update);
    }, []);
}
