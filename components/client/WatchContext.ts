import { createContext, useContext } from 'react';
import type { FightSide } from '@/lib/engine/Fight';

export type WatchedPlayers = Record<FightSide, { id: string; name: string }>;

/** Set while watching someone else's live game: the players are named, and there are no buttons to press. */
export const WatchContext = createContext<WatchedPlayers | null>(null);
export const useWatching = () => useContext(WatchContext);
