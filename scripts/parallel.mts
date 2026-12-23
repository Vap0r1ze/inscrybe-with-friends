import { availableParallelism } from 'node:os';
import { fork } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

/**
 * Bundles the calling script into one file that plain Node can run. The way tsx loads modules makes every call from
 * one to another a little slower, which adds up to a fifth of the time over thousands of games.
 */
async function bundleScript(): Promise<string> {
    const outfile = fileURLToPath(new URL(`../node_modules/.cache/scripts/${basename(process.argv[1])}-${process.pid}.mjs`, import.meta.url));
    await build({
        entryPoints: [process.argv[1]],
        outfile,
        bundle: true,
        platform: 'node',
        format: 'esm',
        // Some packages still use require
        banner: { js: 'import { createRequire } from \'node:module\';\nconst require = createRequire(import.meta.url);' },
        logLevel: 'warning',
    });
    return outfile;
}

/**
 * Runs the calling script once per processor core and collects what each run returns. Resolves to null inside those
 * runs, which should then do nothing more.
 */
export async function inParallel<T>(work: (worker: number, workers: number) => Promise<T>): Promise<T[] | null> {
    if (process.send) {
        // Disconnecting before a big result is fully sent would lose it
        process.send(await work(Number(process.env.WORKER), Number(process.env.WORKERS)), undefined, undefined, () => process.disconnect());
        return null;
    }
    const script = await bundleScript();
    const workers = availableParallelism();
    return await Promise.all(Array.from({ length: workers }, (_, i) => new Promise<T>((resolve, reject) => {
        const child = fork(script, process.argv.slice(2), {
            env: { ...process.env, WORKER: String(i), WORKERS: String(workers) },
            // Not the ones that load tsx
            execArgv: [],
        });
        child.once('message', message => resolve(message as T));
        child.once('error', reject);
        // Does nothing if the result came first
        child.once('close', code => reject(new Error(`A worker stopped with code ${code} and no result`)));
    }))).finally(() => rm(script, { force: true }));
}
