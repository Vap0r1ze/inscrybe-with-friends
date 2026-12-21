import { createContext, useContext } from 'react';
import type { FightSide } from '@/lib/engine/Fight';

export interface ReplayView {
    names: Record<FightSide, string>;
    /** Whether the pile sizes are known: games from before replays didn't save them. */
    piles: boolean;
}

/** Set while watching a replay: both hands are shown, nothing can be clicked, and the players are named. */
export const ReplayContext = createContext<ReplayView | null>(null);
export const useReplay = () => useContext(ReplayContext);
