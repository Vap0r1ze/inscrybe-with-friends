import { availableParallelism } from 'node:os';
import { fork } from 'node:child_process';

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
    const workers = availableParallelism();
    return await Promise.all(Array.from({ length: workers }, (_, i) => new Promise<T>((resolve, reject) => {
        const child = fork(process.argv[1], process.argv.slice(2), {
            env: { ...process.env, WORKER: String(i), WORKERS: String(workers) },
        });
        child.once('message', message => resolve(message as T));
        child.once('error', reject);
        // Does nothing if the result came first
        child.once('close', code => reject(new Error(`A worker stopped with code ${code} and no result`)));
    })));
}
