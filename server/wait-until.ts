type RequestContext = { waitUntil?: (promise: Promise<unknown>) => void };

/**
 * Same as `waitUntil` from @vercel/functions, whose index also loads Node code that middleware can't run.
 * Vercel puts the request's context under this symbol.
 */
export function waitUntil(promise: Promise<unknown>) {
    const store = (globalThis as { [key: symbol]: { get?: () => RequestContext | undefined } | undefined })[Symbol.for('@vercel/request-context')];
    store?.get?.()?.waitUntil?.(promise);
}
