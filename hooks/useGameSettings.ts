import { create } from 'zustand';
import { useMemo } from 'react';
import { GameSettings, getDefaultSettings } from '@/lib/gameSettings';
import { RULESET_IDS, isRulesetId } from '@/lib/defs/prints';

interface GameSettingsStore {
    changes: Partial<GameSettings>;
    change(changes: Partial<GameSettings>): void;
    reset(): void;
}
const useGameSettingsStore = create<GameSettingsStore>(set => ({
    changes: {},
    change: changes => set(state => ({ changes: { ...state.changes, ...changes } })),
    reset: () => set({ changes: {} }),
}));

/** The settings your next game will use: the ruleset's own, with your changes. Kept until the page is reloaded. */
export function useGameSettings(ruleset?: string) {
    const { changes, change, reset } = useGameSettingsStore();
    const id = ruleset && isRulesetId(ruleset) ? ruleset : RULESET_IDS[0];
    const settings = useMemo((): GameSettings => ({ ...getDefaultSettings(id), ...changes }), [id, changes]);
    return { ruleset: id, settings, change, reset };
}
