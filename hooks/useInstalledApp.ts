import { useSyncExternalStore } from 'react';

let installed: boolean | undefined;
/** Checked once per page load, because the game's fullscreen button changes the display mode. */
function isInstalledApp() {
    return installed ??= window.matchMedia('(display-mode: standalone)').matches;
}

const subscribe = () => () => {};

/** Whether Inscrybe runs as an installed app or the Android app, instead of in a browser tab. */
export function useInstalledApp() {
    return useSyncExternalStore(subscribe, isInstalledApp, () => false);
}

/** Where links home lead. The home page introduces the game to visitors, so the app starts at the Play menu instead. */
export function useHomeHref() {
    return useInstalledApp() ? '/play' : '/';
}
