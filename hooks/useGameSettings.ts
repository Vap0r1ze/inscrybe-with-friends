import { create } from 'zustand';
import { DEFAULT_GAME_SETTINGS, GameSettings } from '@/lib/gameSettings';

interface GameSettingsStore {
    settings: GameSettings;
    change(settings: Partial<GameSettings>): void;
}
/** The settings your next game will use. Kept until the page is reloaded. */
export const useGameSettings = create<GameSettingsStore>(set => ({
    settings: DEFAULT_GAME_SETTINGS,
    change: settings => set(state => ({ settings: { ...state.settings, ...settings } })),
}));
