import { useReplay } from '@/components/client/ReplayContext';
import { useWatching } from '@/components/client/WatchContext';

// Replays and watched games only show the moves
export function useViewOnly(): boolean {
    const replay = useReplay();
    const watching = useWatching();
    return !!watching || !!replay;
}
