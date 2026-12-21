import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export type VolumeType = 'all' | 'sfx' | 'music';
/** full: chromatic aberration + bloom. light: a colour grade that stands in for the aberration, + bloom. */
export type ScreenEffects = 'full' | 'light';

interface SettingsStore {
    volume: Record<VolumeType, number>;
    setVolume(type: VolumeType, value: number): void;
    getVolume(type: VolumeType): number;
    /** Multiplies how fast game events play out: 2 is twice as fast. */
    animationSpeed: number;
    setAnimationSpeed(speed: number): void;
    /** null until picked: phones get light, everything else full. */
    screenEffects: ScreenEffects | null;
    setScreenEffects(effects: ScreenEffects): void;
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
            animationSpeed: 1,
            setAnimationSpeed: (speed) => set({ animationSpeed: speed }),
            screenEffects: null,
            setScreenEffects: (effects) => set({ screenEffects: effects }),
        }),
        {
            name: 'settings',
            storage: createJSONStorage(() => localStorage),
        },
    )
);

const PHONE_QUERY = '(max-width: 600px)';
export function defaultScreenEffects(): ScreenEffects {
    return typeof window !== 'undefined' && window.matchMedia(PHONE_QUERY).matches ? 'light' : 'full';
}
export function useScreenEffects(): ScreenEffects {
    return useSettingsStore(state => state.screenEffects) ?? defaultScreenEffects();
}
