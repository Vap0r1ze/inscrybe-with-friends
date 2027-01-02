type Listener = (event: string, data: unknown) => void;

const globalForRealtime = global as unknown as {
    localRealtimeListeners?: Map<string, Set<Listener>>;
};

const listeners = globalForRealtime.localRealtimeListeners ?? new Map<string, Set<Listener>>();
if (process.env.NODE_ENV !== 'production') globalForRealtime.localRealtimeListeners = listeners;

export function subscribeLocalRealtime(target: string, listener: Listener) {
    const targetListeners = listeners.get(target) ?? new Set<Listener>();
    targetListeners.add(listener);
    listeners.set(target, targetListeners);

    return () => {
        targetListeners.delete(listener);
        if (!targetListeners.size) listeners.delete(target);
    };
}

export const getLocalTargets = (prefix: string) => [...listeners.keys()].filter(target => target.startsWith(prefix));

export function publishLocalRealtime(target: string, event: string, data: unknown) {
    for (const listener of listeners.get(target) ?? []) listener(event, data);
}
