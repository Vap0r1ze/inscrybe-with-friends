import { Spritesheet } from '@/lib/spritesheets';
import { BattleSprites, BattleTheme } from '@/lib/spritesheets/battle';
import { useLayoutEffect, useMemo } from 'react';
import { create } from 'zustand';

interface BattleThemeStore {
    theme: BattleTheme;
}
export const useBattleThemeStore = create<BattleThemeStore>(() => ({
    theme: 'nature',
}));

export function useBattleTheme(theme: BattleTheme) {
    useLayoutEffect(() => {
        useBattleThemeStore.setState({ theme });
        return () => useBattleThemeStore.setState({ theme: 'nature' });
    }, [theme]);
}

export function useBattleSheet(): Spritesheet {
    const theme = useBattleThemeStore(state => state.theme);
    const sheet = useMemo(() => BattleSprites(theme), [theme]);
    return sheet;
}
