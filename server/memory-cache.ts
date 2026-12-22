type SetOptions = {
    PXAT?: number;
    PX?: number;
    // Only set the key if it doesn't exist
    NX?: true;
};

type CacheMulti = {
    del(key: string): CacheMulti;
    set(key: string, value: string | number): CacheMulti;
    hDel(key: string, field: string): CacheMulti;
    exec(): Promise<unknown[]>;
};

export type Cache = {
    get(key: string): Promise<string | null>;
    set(key: string, value: string | number, options?: SetOptions): Promise<string | null>;
    del(key: string): Promise<number>;
    exists(key: string): Promise<number>;
    incr(key: string): Promise<number>;
    pTTL(key: string): Promise<number>;
    hGetAll(key: string): Promise<Record<string, string>>;
    hSet(key: string, field: string, value: string): Promise<number>;
    hSet(key: string, values: Record<string, string>): Promise<number>;
    hDel(key: string, field: string): Promise<number>;
    multi(): CacheMulti;
    eval(script: string, options: { keys: string[] }): Promise<number | null>;
};

type CacheValue =
    | { kind: 'string'; value: string; expiresAt?: number }
    | { kind: 'hash'; value: Record<string, string>; expiresAt?: number };

const globalForMemoryCache = global as unknown as {
    memoryCache?: MemoryCache;
};

class MemoryCache implements Cache {
    private readonly values = new Map<string, CacheValue>();

    private read(key: string) {
        const entry = this.values.get(key);
        if (!entry?.expiresAt || entry.expiresAt > Date.now()) return entry;
        this.values.delete(key);
    }

    async get(key: string) {
        const entry = this.read(key);
        return entry?.kind === 'string' ? entry.value : null;
    }

    async set(key: string, value: string | number, options: SetOptions = {}) {
        if (options.NX && this.read(key)) return null;
        const expiresAt = options.PXAT ?? (options.PX ? Date.now() + options.PX : undefined);
        this.values.set(key, { kind: 'string', value: String(value), expiresAt });
        return 'OK';
    }

    async del(key: string) {
        return Number(this.values.delete(key));
    }

    async exists(key: string) {
        return Number(Boolean(this.read(key)));
    }

    async incr(key: string) {
        const value = +(await this.get(key) ?? 0) + 1;
        await this.set(key, String(value));
        return value;
    }

    async pTTL(key: string) {
        const entry = this.read(key);
        if (!entry) return -2;
        return entry.expiresAt ? Math.max(0, entry.expiresAt - Date.now()) : -1;
    }

    async hGetAll(key: string) {
        const entry = this.read(key);
        return entry?.kind === 'hash' ? { ...entry.value } : {};
    }

    async hSet(key: string, fieldOrValues: string | Record<string, string>, maybeValue?: string) {
        const entry = this.read(key);
        const hash = entry?.kind === 'hash' ? entry.value : {};
        let added = 0;
        const values = typeof fieldOrValues === 'string'
            ? { [fieldOrValues]: maybeValue! }
            : fieldOrValues;

        for (const [field, value] of Object.entries(values)) {
            if (!(field in hash)) added++;
            hash[field] = value;
        }
        this.values.set(key, { kind: 'hash', value: hash });
        return added;
    }

    async hDel(key: string, field: string) {
        const entry = this.read(key);
        if (entry?.kind !== 'hash' || !(field in entry.value)) return 0;
        delete entry.value[field];
        return 1;
    }

    multi(): CacheMulti {
        const operations: Array<() => Promise<unknown>> = [];
        const multi: CacheMulti = {
            del: (key) => {
                operations.push(() => this.del(key));
                return multi;
            },
            set: (key, value) => {
                operations.push(() => this.set(key, value));
                return multi;
            },
            hDel: (key, field) => {
                operations.push(() => this.hDel(key, field));
                return multi;
            },
            exec: async () => Promise.all(operations.map(operation => operation())),
        };
        return multi;
    }

    async eval(_script: string, { keys }: { keys: string[] }) {
        const key = keys[0];
        if (!key) return null;
        const value = +(await this.get(key) ?? 0) - 1;
        if (value <= 0) {
            await this.del(key);
            return 0;
        }
        await this.set(key, String(value));
        return value;
    }
}

export const memoryCache = globalForMemoryCache.memoryCache ?? new MemoryCache();
if (process.env.NODE_ENV !== 'production') globalForMemoryCache.memoryCache = memoryCache;
