import { createContext, useCallback, useContext, useMemo } from 'react';
import { rulesets } from '@/lib/defs/prints';
import { hasSideDecks } from '@/lib/engine/Card';
import { FIGHT_SIDES, Fight, FightSide } from '@/lib/engine/Fight';
import { FightClient, useClientStore } from './useClientStore';

export const ClientContext = createContext<string | null>(null);

export function useClient(throwIfMissing?: false): FightClient | null;
export function useClient(throwIfMissing: true): FightClient;
export function useClient<T = FightClient>(throwIfMissing: true, selector: (client: FightClient) => T): T;
export function useClient<T = FightClient>(throwIfMissing: false, selector: (client: FightClient) => T): T | null;
export function useClient<T = FightClient>(throwIfMissing?: boolean, selector: (client: FightClient) => T = (client => client as T)): T | null {
    const id = useContext(ClientContext);
    if (throwIfMissing && !id) throw new Error('Missing client context!');
    return useClientStore(state => {
        if (!id) return null;
        const client = state.clients[id];
        if (!client && throwIfMissing) throw new Error('Missing client!');
        if (!client) return null;
        return selector(client);
    });
}

/**
 * Subscribes to one part of the fight. commitEvents replaces every object an event changes,
 * so the selector may return objects from the fight, but must not build new ones.
 */
export function useFight<T>(selector: (fight: Fight<'player'>) => T): T {
    return useClient(true, client => selector(client.fight));
}

export function useHasSide(side: FightSide): boolean {
    return useFight(({ opts, players }) => hasSideDecks(rulesets[opts.ruleset]) || players[side].deckSizes.side > 0);
}

export function useFightGetter() {
    const id = useContext(ClientContext);
    if (!id) throw new Error('Missing client context!');
    return useCallback(() => {
        const client = useClientStore.getState().clients[id];
        if (!client) throw new Error('Missing client!');
        return client.fight;
    }, [id]);
}

export function useClientProp<T extends keyof FightClient>(prop: T) {
    const id = useContext(ClientContext);
    const value = useClient(true, client => client[prop]);
    const setProp = useCallback((value: FightClient[T]) => {
        if (!id) return;
        useClientStore.getState().setClient(id, client => ({
            ...client,
            [prop]: value,
        }));
    }, [id, prop]);
    return [value, setProp] as const;
}

export function useHolding() {
    const [holdingIdx, setHolding] = useClientProp('holding');
    const holdingMidplay = useClient(true, client => {
        if (client.animating?.event.type === 'play') {
            return client.animating.event.fromHand?.[1] === client.holding;
        }
    });
    const mustPlay = useFight(fight => fight.mustPlay.player);
    return [holdingMidplay ? null : (mustPlay ?? holdingIdx), setHolding] as const;
}

export function useWinner() {
    const fightLives = useFight(fight => fight.opts.lives);
    const players = useFight(fight => fight.players);
    const winner = useMemo(() => {
        for (const side of FIGHT_SIDES) {
            if (players[side].deaths >= fightLives) return FIGHT_SIDES.filter(s => s !== side)[0];
        }
        return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [players.opposing.deaths, players.player.deaths]);
    return winner;
}
