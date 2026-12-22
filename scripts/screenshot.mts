// Screenshots pages of the local dev stack in Chromium and Firefox, signed in as a local user.
// Usage: pnpm screenshot [paths...] [--browsers chromium,firefox] [--user local-alice] [--css "..."] [--wait 2500]
// Starts `pnpm dev:local` itself when nothing is listening on --base (default http://localhost:3000).
import { execSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
        browsers: { type: 'string', default: 'chromium,firefox' },
        user: { type: 'string', default: 'local-alice' },
        base: { type: 'string', default: 'http://localhost:3000' },
        out: { type: 'string', default: 'screenshots' },
        css: { type: 'string' },
        wait: { type: 'string', default: '2500' },
        width: { type: 'string', default: '1280' },
        height: { type: 'string', default: '800' },
    },
});

// Playwright is not a project dependency: it is expected as a global install,
// found through NODE_PATH or npm's global root. These types cover only what this script uses.
type Page = {
    on(event: 'pageerror', listener: (err: Error) => void): void
    goto(url: string, options?: { waitUntil?: 'networkidle', timeout?: number }): Promise<unknown>
    evaluate<Arg, Result>(fn: (arg: Arg) => Promise<Result>, arg: Arg): Promise<Result>
    addStyleTag(options: { content: string }): Promise<unknown>
    waitForTimeout(ms: number): Promise<void>
    screenshot(options: { path: string }): Promise<unknown>
};
type Browser = {
    newPage(options: { viewport: { width: number, height: number } }): Promise<Page>
    close(): Promise<void>
};
type BrowserType = { launch(): Promise<Browser> };
type Playwright = Record<'chromium' | 'firefox' | 'webkit', BrowserType>;
function loadPlaywright(): Playwright | null {
    const roots = [import.meta.url];
    try {
        roots.push(join(execSync('npm root -g', { encoding: 'utf8' }).trim(), 'noop.js'));
    } catch { /* npm missing */ }
    for (const root of roots) {
        try {
            return createRequire(root)('playwright');
        } catch { /* try next */ }
    }
    return null;
}
const playwright = loadPlaywright();
if (!playwright) {
    console.error('playwright is not installed. Run `npm i -g playwright` and `playwright install chromium firefox`.');
    process.exit(1);
}

const paths = positionals.length ? positionals : ['/play'];
const outDir = resolve(values.out!);
mkdirSync(outDir, { recursive: true });

async function isUp() {
    try {
        await fetch(values.base!, { signal: AbortSignal.timeout(3000) });
        return true;
    } catch {
        return false;
    }
}

let server: ChildProcess | undefined;
if (!await isUp()) {
    console.log('Starting pnpm dev:local...');
    server = process.platform === 'win32'
        ? spawn('pnpm dev:local', { stdio: 'ignore', shell: true })
        : spawn('pnpm', ['dev:local'], { stdio: 'ignore', detached: true });
    const deadline = Date.now() + 180_000;
    while (!await isUp()) {
        if (Date.now() > deadline) throw new Error('dev server did not start within 3 minutes');
        await new Promise(r => setTimeout(r, 2000));
    }
}

function stopServer() {
    if (!server?.pid) return;
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(server.pid), '/t', '/f']);
    else process.kill(-server.pid);
}

try {
    for (const name of values.browsers!.split(',')) {
        const type = playwright[name as 'chromium' | 'firefox' | 'webkit'];
        if (!type) throw new Error(`unknown browser ${name}`);
        const browser = await type.launch().catch(err => {
            console.error(`Could not launch ${name}: run \`playwright install ${name}\`.\n${err.message}`);
            return null;
        });
        if (!browser) continue;
        const page = await browser.newPage({
            viewport: { width: Number(values.width), height: Number(values.height) },
        });
        page.on('pageerror', err => console.log(`[${name}] page error: ${err.message}`));

        await page.goto(new URL('/auth/signin', values.base).href);
        const signedIn = await page.evaluate(async userId => (await fetch('/api/local-auth', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId }),
        })).ok, values.user!);
        if (!signedIn) console.log(`[${name}] local sign-in failed, continuing signed out`);

        for (const path of paths) {
            await page.goto(new URL(path, values.base).href, { waitUntil: 'networkidle', timeout: 120_000 });
            if (values.css) await page.addStyleTag({ content: values.css });
            await page.waitForTimeout(Number(values.wait));
            const file = join(outDir, `${path.replace(/^\/|\/$/g, '').replace(/[^\w-]+/g, '_') || 'index'}-${name}.png`);
            await page.screenshot({ path: file });
            console.log(file);
        }
        await browser.close();
    }
} finally {
    stopServer();
}
