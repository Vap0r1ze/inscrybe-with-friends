export async function register() {
    // Validate at server startup only, never while `next build` prerenders.
    if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.NEXT_PHASE !== 'phase-production-build') {
        await import('./lib/env');
    }
}
