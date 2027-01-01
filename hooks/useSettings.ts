import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export type VolumeType = 'all' | 'sfx' | 'music';
/** full: chromatic aberration + bloom. light: a colour grade that stands in for the aberration, + bloom. */
export type ScreenEffects = 'full' | 'light';
export type HiddenMusic = 'off' | 'quiet' | 'normal';

interface SettingsStore {
    volume: Record<VolumeType, number>;
    setVolume(type: VolumeType, value: number): void;
    getVolume(type: VolumeType): number;
    hiddenMusic: HiddenMusic;
    setHiddenMusic(music: HiddenMusic): void;
    /** Multiplies how fast game events play out: 2 is twice as fast. */
    animationSpeed: number;
    setAnimationSpeed(speed: number): void;
    /** null until picked: phones get light, everything else full. */
    screenEffects: ScreenEffects | null;
    setScreenEffects(effects: ScreenEffects): void;
    /** null until picked: follows the browser's prefers-reduced-motion. */
    reducedMotion: boolean | null;
    setReducedMotion(reduced: boolean): void;
}
export const useSettingsStore = create(
    persist<SettingsStore>(
        (set, get) => ({
            volume: { all: 0.5, sfx: 1, music: 0.7 },
            setVolume: (type, value) => set(state => ({
                ...state, volume: {
                    ...state.volume,
                    [type]: value,
                },
            })),
            getVolume: (type) => get().volume.all * get().volume[type],
            hiddenMusic: 'off',
            setHiddenMusic: (music) => set({ hiddenMusic: music }),
            animationSpeed: 1,
            setAnimationSpeed: (speed) => set({ animationSpeed: speed }),
            screenEffects: null,
            setScreenEffects: (effects) => set({ screenEffects: effects }),
            reducedMotion: null,
            setReducedMotion: (reduced) => set({ reducedMotion: reduced }),
        }),
        {
            name: 'settings',
            storage: createJSONStorage(() => localStorage),
        },
    )
);

/** How fast events play: the player's setting, never 0. */
export function getAnimationSpeed() {
    const speed = useSettingsStore.getState().animationSpeed;
    return Number.isFinite(speed) && speed > 0 ? speed : 1;
}

export const PHONE_QUERY = '(max-width: 600px)';
export function defaultScreenEffects(): ScreenEffects {
    return typeof window !== 'undefined' && window.matchMedia(PHONE_QUERY).matches ? 'light' : 'full';
}
export function useScreenEffects(): ScreenEffects {
    return useSettingsStore(state => state.screenEffects) ?? defaultScreenEffects();
}

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
function subscribeReducedMotion(onChange: () => void) {
    const query = window.matchMedia(REDUCED_MOTION_QUERY);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
}
/** Whether to cut animations down: the player's pick, or the browser's preference until they pick. */
export function useReducedMotion(): boolean {
    const preferred = useSyncExternalStore(
        subscribeReducedMotion,
        () => window.matchMedia(REDUCED_MOTION_QUERY).matches,
        () => false,
    );
    return useSettingsStore(state => state.reducedMotion) ?? preferred;
}
