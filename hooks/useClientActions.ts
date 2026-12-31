import { useCallback, useContext, useRef } from 'react';
import { Action, ActionRes, PlayerMessage } from '@/lib/engine/Actions';
import { ErrorType, FightError } from '@/lib/engine/Errors';
import { triggerActionSound } from './useAudio';
import { ClientContext } from './useClient';
import { useClientStore } from './useClientStore';
import { useGameStore } from './useGameStore';

type ErrorHandlers = Partial<Record<ErrorType, (error: FightError) => Promise<void> | void>>;
export function useClientActions() {
    const id = useContext(ClientContext);
    if (!id) throw new Error('Missing client context!');
    const ratelimitRef = useRef<number[]>([]);
    const send = useCallback((
        msg: PlayerMessage,
        handlers?: ErrorHandlers,
    ) => {
        if (useClientStore.getState().clients[id]?.pending) return;
        useClientStore.getState().setClient(id, client => ({ ...client, pending: true }));

        const startTime = Date.now();
        ratelimitRef.current.push(startTime);
        if (ratelimitRef.current.length >= 10) {
            const first = ratelimitRef.current[0];
            const last = ratelimitRef.current.at(-1)!;
            // TODO: better detection, maybe force the callers to report their mouse events and detect duplicates?
            // if (last - first < 3000) throw new Error(`Caught client in an action loop! Please report this! [${type}:${data.type}]`);
            ratelimitRef.current.shift();
        }

        const promise = useGameStore.getState().sendPlayerMessage(id, msg);
        return promise.then(() => {
            console.log(
                '%s<%o> to %o took %oms',
                msg.type === 'action' ? 'Action' : 'Response',
                msg.type === 'action' ? msg.action.type : msg.res.type,
                id,
                Date.now() - startTime
            );
            if (msg.type === 'action') triggerActionSound(msg.action.type);
        }).catch(error => {
            if (error instanceof FightError) {
                const handler = handlers?.[error.type];
                if (handler) return handler(error);
            };
            throw error;
        }).catch(error => {
            if (typeof error.message !== 'string') throw error;
            useClientStore.getState().setClient(id, client => ({
                ...client,
                errors: [...client.errors, error.message],
            }));
        }).catch(error => {
            console.error(error);
        }).finally(() => {
            useClientStore.getState().setClient(id, client => ({ ...client, pending: false }));
        });
    }, [id]);
    const sendAction = useCallback(<T extends Action['type']>(type: T, data: Omit<Action<T>, 'type'>, handlers?: ErrorHandlers) => {
        const msg: PlayerMessage = { type: 'action', action: { type, ...data } as never as Action };
        return send(msg, handlers);
    }, [send]);
    const sendResponse = useCallback(<T extends ActionRes['type']>(type: T, data: Omit<ActionRes<T>, 'type'>, handlers?: ErrorHandlers) => {
        const msg: PlayerMessage = { type: 'response', res: { type, ...data } as never as ActionRes };
        return send(msg, handlers);
    }, [send]);
    return { sendAction, sendResponse };
}
