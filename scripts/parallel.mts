import { availableParallelism } from 'node:os';
import { fork } from 'node:child_process';
import { rmSync } from 'node:fs';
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
 * Starts the calling script on every processor core. Each copy waits here and does `work` on the tasks it's handed, and
 * gets null, so it should then do nothing more. The script itself gets a function that has a list of tasks done and
 * resolves to their results, in the same order. Use it as often as needed: the copies keep running in between, since
 * Node plays the first hundred or so games on each of them at half speed.
 */
export async function inParallel<Task, Result>(work: (task: Task) => Promise<Result>): Promise<((tasks: Task[]) => Promise<Result[]>) | null> {
    if (process.send) {
        process.on('message', async (tasks: Task[]) => {
            const results: Result[] = [];
            for (const task of tasks) results.push(await work(task));
            process.send!(results);
        });
        return null;
    }

    const script = await bundleScript();
    process.once('exit', () => rmSync(script, { force: true }));
    const workers = Array.from({ length: availableParallelism() }, () => {
        // Without tsx's options, which would load it in every worker. Threads in one process are a little slower.
        const worker = fork(script, process.argv.slice(2), { execArgv: [], serialization: 'advanced' });
        worker.unref();
        worker.channel!.unref();
        return worker;
    });

    return async tasks => {
        const results: Result[] = [];
        let next = 0;
        await Promise.all(workers.map(worker => new Promise<void>((resolve, reject) => {
            let first = 0;
            const giveTasks = () => {
                first = next;
                // Fewer and fewer at once, so that all workers finish at about the same time
                next += Math.ceil((tasks.length - next) / workers.length / 10);
                if (first < next) worker.send(tasks.slice(first, next));
                else stop(resolve);
            };
            const onClose = (code: number | null) => stop(() => reject(new Error(`A worker stopped with code ${code}`)));
            const onResults = (done: Result[]) => {
                for (const [i, result] of done.entries()) results[first + i] = result;
                giveTasks();
            };
            const stop = (settle: () => void) => {
                worker.off('message', onResults).off('close', onClose);
                // Lets the script end while its workers wait for more
                worker.unref();
                worker.channel?.unref();
                settle();
            };
            worker.on('message', onResults).on('close', onClose);
            worker.ref();
            worker.channel!.ref();
            giveTasks();
        })));
        return results;
    };
}
