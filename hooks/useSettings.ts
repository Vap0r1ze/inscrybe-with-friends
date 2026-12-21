import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export type VolumeType = 'all' | 'sfx' | 'music';

interface SettingsStore {
    volume: Record<VolumeType, number>;
    setVolume(type: VolumeType, value: number): void;
    getVolume(type: VolumeType): number;
    /** Multiplies how fast game events play out: 2 is twice as fast. */
    animationSpeed: number;
    setAnimationSpeed(speed: number): void;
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
        }),
        {
            name: 'settings',
            storage: createJSONStorage(() => localStorage),
        },
    )
);
