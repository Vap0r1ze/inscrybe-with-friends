import { triggerSound } from './useAudio';
import { useClientActions } from './useClientActions';
import { useClientProp, useFight } from './useClient';

/** The bell and hammer, shared by the desktop side panel and the phone hand bar. */
export function useTurnButtons() {
    // Off while a choice (like Hoarder's pick) is pending: the turn can't end or change until it's answered.
    const enabled = useFight(fight => fight.turn.side === 'player' && fight.turn.phase === 'play' && !fight.waitingFor);
    // With no limit it's -1
    const hasHammer = useFight(fight => fight.opts.hammersPerTurn !== 0);
    const [hammering, setHammering] = useClientProp('hammering');
    const { sendAction } = useClientActions();

    const ringBell = () => {
        sendAction('bellRing', {});
    };
    const toggleHammer = () => {
        setHammering(!hammering);
        if (!hammering) triggerSound('select');
    };

    return { enabled, canHammer: enabled && hasHammer, hammering, ringBell, toggleHammer };
}
