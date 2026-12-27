import { seedRandom } from './seedRandom';

export function assert(value: unknown, issue: string): asserts value {
    if (value) return;

    console.error(issue);
}

export function fromEntries<K extends string | number | symbol, V>(entries: Iterable<readonly [K, V]>) {
    return Object.fromEntries(entries) as Record<K, V>;
}

export function entries<K extends string | number | symbol, V>(obj: { [key in K]?: V }) {
    return Object.entries(obj) as [K, V][];
}

export function assign<T extends object>(obj: T, ...sources: Partial<T>[]): T {
    return Object.assign(obj, ...sources);
}

export function clone<T>(obj: T) {
    return JSON.parse(JSON.stringify(obj)) as T;
}

/** Whether two values hold the same data. Only for plain objects, lists and simple values. */
export function isEqual(a: unknown, b: unknown): boolean {
    if (Object.is(a, b) || a === b) return true;
    if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length
        && keys.every(key => Object.hasOwn(b, key) && isEqual(a[key as keyof typeof a], b[key as keyof typeof b]));
}

/** Remembers what a function returned for the same arguments. */
export function memoize<Args extends string[], T>(fn: (...args: Args) => T): (...args: Args) => T {
    const results = new Map<string, T>();
    return (...args) => {
        const key = args.join(':');
        if (!results.has(key)) results.set(key, fn(...args));
        return results.get(key)!;
    };
}

export function upperFirst(text: string) {
    return text.charAt(0).toUpperCase() + text.slice(1);
}

export function intersperse<T, S>(list: T[], separator: S): (T | S)[] {
    return list.flatMap((item, i) => i > 0 ? [separator, item] : [item]);
}

export function intersperseFn<T, S>(list: T[], separator: (i: number) => S): (T | S)[] {
    return list.flatMap((item, i) => i > 0 ? [separator(i), item] : [item]);
}

export function join<T, J = T>(lists: T[][], joiner: J): (T | J)[] {
    return lists.flatMap((list, i) => i > 0 ? [joiner, ...list] : list);
}

export function random<T>(list: T[]) {
    return list[Math.floor(Math.random() * list.length)];
}

export function* namespacedIndexes<T>(list: T[], namespaceFn: (obj: T) => string) {
    const namespaces = new Map<string, number>();

    for (const obj of list) {
        const namespace = namespaceFn(obj);
        const index = namespaces.get(namespace) ?? 0;

        yield [obj, `${namespace}:${index}`] as const;

        namespaces.set(namespace, index + 1);
    }
}

export function includes<const T>(list: T[], item: unknown): item is T {
    return list.indexOf(item as T) !== -1;
}

export function shuffle<T>(list: T[], seed?: string) {
    const rand = seed == null ? Math.random : seedRandom(seed);

    if (list.constructor !== Array) throw new Error('Input is not an array');
    let i = list.length;

    while (0 !== i) {
        var j = Math.floor(rand() * (i--));

        var temp = list[i];
        list[i] = list[j];
        list[j] = temp;
    }
    return list;
}

// Next Stuff

export const isClient = typeof window === 'object';

export function getBaseUrl() {
    if (isClient)
        return '';
    if (process.env.VERCEL_URL)
        return `https://${process.env.VERCEL_URL}`;
    return `http://localhost:${process.env.PORT ?? 3000}`;
}

// DOM Stuff

const COLOR_COMPUTE = '--color-compute';
export function getComputedColor(target: HTMLElement, cssColor: string) {
    target.style.setProperty(COLOR_COMPUTE, cssColor);
    const computedColor = getComputedStyle(target).getPropertyValue(COLOR_COMPUTE);
    target.style.removeProperty(COLOR_COMPUTE);

    return computedColor;
}

// Rough length of time for labels like "2h ago" or "23h left"
/** Like formatDuration, in words: "2 days", "1 hour". */
export function formatLongDuration(ms: number) {
    const minutes = Math.max(1, Math.floor(ms / 60_000));
    const [n, unit] = minutes < 60 ? [minutes, 'minute']
        : minutes < 24 * 60 ? [Math.floor(minutes / 60), 'hour']
            : [Math.floor(minutes / 60 / 24), 'day'];
    return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

export function formatDuration(ms: number) {
    const minutes = Math.max(1, Math.floor(ms / 60_000));
    if (minutes < 60) return `${minutes}m`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h`;
    return `${Math.floor(hours / 24)}d`;
}

/** To a tenth of a minute. */
export const minutesSince = (time: number) => Math.round((Date.now() - time) / 6000) / 10;
