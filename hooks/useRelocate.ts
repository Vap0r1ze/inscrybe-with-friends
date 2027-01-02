import { useClientProp, useFight } from './useClient';
import { useClientActions } from './useClientActions';
import { useViewOnly } from './useViewOnly';

export function useRelocate() {
    const viewOnly = useViewOnly();
    const waiting = useFight(fight => !viewOnly && fight.waitingFor?.side === 'player' && fight.waitingFor.req.type === 'relocate' ? fight.waitingFor.req : null);
    const [pending] = useClientProp('pending');
    const [relocating, setRelocating] = useClientProp('relocating');
    const { sendResponse } = useClientActions();
    const req = pending ? null : waiting;
    const card = req && relocating?.req === req ? relocating.card : null;
    return {
        req,
        card,
        pick: (card: number | null) => setRelocating(req && card != null ? { req, card } : null),
        move: (space: number) => card != null && sendResponse('relocate', { move: [card, space] }),
    };
}
