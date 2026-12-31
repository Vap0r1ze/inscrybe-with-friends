import { Event, settleEvent } from '@/lib/engine/Events';
import type { FightClient } from './useClientStore';

export function commitEvents(client: FightClient, events: Event[]) {
    const [fight, dirtyPaths] = createTrap(client.fight);
    for (const event of events) {
        settleEvent(fight, event);

        // Fix displaced indexes
        if (client.holding != null && event.type === 'play' && event.fromHand?.[0] === 'player') {
            if (client.holding === event.fromHand[1]) client.holding = null;
            else if (client.holding > event.fromHand[1]) client.holding--;
        }
    }
    for (const path of dirtyPaths) {
        let parent: any = client.fight;
        let dirtyProp: string | null = null;
        for (const prop of path.split('.')) {
            if (dirtyProp) parent = parent[dirtyProp];
            if (parent == null) {
                console.warn('Missing parent for %o in %o', dirtyProp, `fight.${path}`);
                dirtyProp = null;
                break;
            }
            dirtyProp = prop;
        }
        if (dirtyProp && parent[dirtyProp] != null && typeof parent[dirtyProp] === 'object') {
            parent[dirtyProp] = Array.isArray(parent[dirtyProp])
                ? [...parent[dirtyProp]]
                : { ...parent[dirtyProp] };
        }
    }
}

function createTrap<T extends object>(root: T) {
    const dirtyPaths = new Set<string>();
    const cache = new Map<string, any>();
    const reverseProxy = new Map<object, object>();
    const makeTrap = <O extends object>(obj: O, path: string[]): O => {
        const trap = new Proxy(obj, {
            set(target, prop, value) {
                const originalObj = reverseProxy.get(value);
                if (originalObj) value = originalObj;
                for (let i = 0; i <= path.length; i++)
                    dirtyPaths.add(path.slice(0, i).join('.'));
                return Reflect.set(target, prop, value);
            },
            deleteProperty(target, prop) {
                for (let i = 0; i <= path.length; i++)
                    dirtyPaths.add(path.slice(0, i).join('.'));
                return Reflect.deleteProperty(target, prop);
            },
            get(target, prop) {
                const value = Reflect.get(target, prop);
                if (typeof value !== 'object' || value == null || typeof prop === 'symbol') return value;
                // Settlers replace cards instead of changing them, so there's nothing to watch inside one
                if (path.length === 2 && ['field', 'hands', 'haunted'].includes(path[0])) return value;
                const newPath = [...path, prop];
                const trap = cache.get(newPath.join('.')) ?? makeTrap(value, newPath);
                return trap;
            },
        });
        cache.set(path.join('.'), trap);
        reverseProxy.set(trap, obj);
        return trap;
    };
    return [makeTrap(root, []), dirtyPaths] as const;
}
