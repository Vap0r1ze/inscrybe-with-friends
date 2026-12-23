import { createContext, useContext } from 'react';
import type { FightSide } from '@/lib/engine/Fight';

export interface ReplayView {
    names: Record<FightSide, string>;
    /** Whether each side's pile sizes are known: games from before replays didn't save them. */
    piles: Record<FightSide, boolean>;
}

/** Set while watching a replay: both hands are shown, nothing can be clicked, and the players are named. */
export const ReplayContext = createContext<ReplayView | null>(null);
export const useReplay = () => useContext(ReplayContext);
