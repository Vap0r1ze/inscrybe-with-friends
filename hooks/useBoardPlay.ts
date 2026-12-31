import { useCallback, useEffect, useMemo } from 'react';
import { rulesets } from '@/lib/defs/prints';
import { Sigil } from '@/lib/defs/sigils';
import { getBloods, getRoomOnSac, getSacRules } from '@/lib/engine/field';
import { triggerSound } from './useAudio';
import { useClientProp, useFight, useHolding } from './useClient';
import { useClientActions } from './useClientActions';
import { useSet } from './useSet';
import { useViewOnly } from './useViewOnly';

export function useBoardPlay() {
    const prints = useFight(fight => rulesets[fight.opts.ruleset].prints);
    const field = useFight(fight => fight.field.player);
    const hand = useFight(fight => fight.hands.player);
    const viewOnly = useViewOnly();
    const isPlayTurn = useFight(fight => !viewOnly && fight.turn.side === 'player' && fight.turn.phase === 'play');
    const mustPlay = useFight(fight => fight.mustPlay.player);
    const [hammering, setHammering] = useClientProp('hammering');
    const [holdingIdx, setHolding] = useHolding();
    const [pending] = useClientProp('pending');
    const { sendAction } = useClientActions();
    const [sacs, { clear: clearSacs, toggle: toggleSac }] = useSet<number>();

    const holding = holdingIdx == null ? null : hand[holdingIdx];
    const cost = holding && prints[holding.print].cost;
    const canPlay = !!(isPlayTurn && !pending && holding) && !(cost?.type === 'blood' && holdingIdx !== mustPlay);

    const sacRules = useMemo(() => getSacRules(field, holding), [field, holding]);
    const laneBloods = field.map((card) => getBloods(prints, [card], sacRules));
    const laneCanSac = field.map((card, i) => {
        if (!card || laneBloods[i] <= 0) return false;
        return sacs.includes(i) || getRoomOnSac(field, [card, ...sacs.map(i => field[i])]) >= 1;
    });
    const needsSac = mustPlay == null && cost?.type === 'blood' && laneBloods.reduce((a, b) => a + b) >= cost.amount;

    // Sends the held card; sacrifice picks go through here too once they cover a blood cost
    const sendPlay = useCallback((lane: number) => {
        if (holdingIdx == null || pending) return;
        sendAction('play', { lane, card: holdingIdx, sacs });
        clearSacs();
        setHolding(null);
        setHammering(false);
    }, [clearSacs, holdingIdx, pending, sacs, sendAction, setHolding, setHammering]);
    const onTryPlay = (lane: number) => {
        if (canPlay) sendPlay(lane);
    };

    const onHammer = (lane: number) => {
        if (!hammering || pending) return;
        sendAction('hammer', { lane });
        setHolding(null);
        setHammering(false);
    };

    const onActivate = useCallback((lane: number, sigil: Sigil) => {
        if (pending) return;
        sendAction('activate', { lane, sigil }, {
            InsufficientResources: () => triggerSound('error'),
        });
        setHolding(null);
        setHammering(false);
    }, [pending, sendAction, setHolding, setHammering]);
    const onActivateLane = useMemo(() => {
        return Array.from({ length: field.length }, (card, i) => (sigil: Sigil) => onActivate(i, sigil));
    }, [field.length, onActivate]);

    useEffect(() => {
        if (cost?.type !== 'blood') return;
        const bloods = getBloods(prints, sacs.map(i => field[i]), sacRules);
        if (bloods >= cost.amount) sendPlay(holdingIdx!);
    }, [field, holdingIdx, sacs, sendPlay, cost, prints, sacRules]);

    useEffect(() => {
        clearSacs();
    }, [holding, clearSacs]);

    return {
        canPlay,
        canActivate: isPlayTurn && !pending,
        hammering,
        sacs,
        needsSac,
        laneCanSac,
        toggleSac,
        onTryPlay,
        onHammer,
        onActivateLane,
    };
}
