// Films each animation in the sandbox (/play/animations) with a frozen clock and compares it to saved baselines.
// Usage: pnpm tsx scripts/animation-filmstrip.mts [scenario ids...] [--update] [--base http://localhost:3000]
// Frames go to public/sandbox-shots/<scenario>/<event>-<pct>.png, where the sandbox page shows them.
// Baselines live in tests/animation-baselines/; --update replaces them with this run's frames.
// Starts `pnpm dev:local` itself when nothing is listening on --base.
import { execSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
        update: { type: 'boolean', default: false },
        base: { type: 'string', default: 'http://localhost:3000' },
        user: { type: 'string', default: 'local-alice' },
    },
});

const FRAMES = [0, 25, 50, 75, 100];
const shotsDir = resolve('public/sandbox-shots');
const baselineDir = resolve('tests/animation-baselines');

type Playwright = typeof import('playwright');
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
    console.error('playwright is not installed. Run `npm i -g playwright` and `playwright install chromium`.');
    process.exit(1);
}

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

const changed: string[] = [];
const added: string[] = [];
let frames = 0;

try {
    const browser = await playwright.chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    page.on('pageerror', err => console.log(`page error: ${err.message}`));

    await page.goto(new URL('/auth/signin', values.base).href);
    await page.evaluate(async userId => {
        localStorage.setItem('discordPopupSeed', 'true');
        await fetch('/api/local-auth', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId }),
        });
    }, values.user!);

    // CSS transitions and Web Animations (which motion uses) run on real time, not the fake clock.
    // While filming, pause each one the moment it appears and drive it from the fake clock instead.
    await page.addInitScript(() => {
        type Pinned = Animation & { filmStart?: number };
        const w = window as unknown as { filming?: boolean; pinAnimations?: () => void };
        w.pinAnimations = () => {
            const now = performance.now();
            for (const anim of document.getAnimations() as Pinned[]) {
                anim.filmStart ??= now;
                anim.pause();
                anim.currentTime = now - anim.filmStart;
            }
        };
        const channel = new MessageChannel();
        channel.port1.onmessage = () => {
            if (w.filming) w.pinAnimations!();
            channel.port2.postMessage(null);
        };
        channel.port2.postMessage(null);
    });

    // From here on, time only moves when we say so: animations, timers and the CRT grain all hold still.
    const start = new Date('2026-01-01T00:00:00Z');
    await page.clock.install({ time: start });
    await page.goto(new URL('/play/animations', values.base).href, { timeout: 120_000 });
    // Leave out the dev overlay, and the CRT filter: it is the same on every frame and
    // makes each baseline several times bigger.
    await page.addStyleTag({ content: 'nextjs-portal { display: none !important; } [class*="app-module"][class*="play"] { filter: none !important; }' });
    for (let i = 0; i < 600 && !await page.evaluate(() => !!window.__sandbox); i++) await page.clock.runFor(100);
    // The fake clock still flows with real time until paused; freeze it at a fixed moment.
    await page.clock.pauseAt(new Date(start.getTime() + 10 * 60_000));

    /** Lets fake timers and React (which renders on real time) both catch up. */
    const settle = async () => {
        await page.clock.runFor(200);
        await page.waitForTimeout(100);
        await page.clock.runFor(50);
        await page.waitForTimeout(50);
    };

    const ids = positionals.length ? positionals : await page.evaluate(() => window.__sandbox!.scenarios);
    const stage = page.locator('[class*="animations-module"][class*="stage"]').first();

    for (const id of ids) {
        await page.evaluate(id => window.__sandbox!.open(id), id);
        await settle();
        const events = await page.evaluate(() => window.__sandbox!.events().map(e => e.type));
        const durations = await page.evaluate(() => window.__sandbox!.durations());

        for (let i = 0; i < events.length; i++) {
            const ms = durations[i] * 1000;
            if (!ms) continue; // nothing moves for an instant event

            await page.evaluate(i => window.__sandbox!.jump(i), i);
            await settle();
            await page.evaluate(() => {
                (window as unknown as { filming: boolean }).filming = true;
                window.__sandbox!.step();
            });
            await page.clock.runFor(1); // the queue picks the event up on its next tick
            await page.waitForFunction(() => window.__sandbox!.animating());
            await page.waitForTimeout(100);

            let at = 0;
            for (const pct of FRAMES) {
                // Start one frame in, so the animation has drawn once; stop a moment short of the end,
                // or the step is over and the next state shows.
                const target = Math.min(Math.max(ms * pct / 100, 17), ms - 5);
                if (target > at) await page.clock.runFor(Math.round(target - at));
                at = Math.max(at, Math.round(target));

                // React renders off a real message channel, not the fake clock: give it a moment to catch up.
                await page.waitForTimeout(60);
                await page.evaluate(() => (window as unknown as { pinAnimations(): void }).pinAnimations());

                const name = `${id}/${i}-${pct}.png`;
                const shot = join(shotsDir, name);
                mkdirSync(join(shotsDir, id), { recursive: true });
                const png = await stage.screenshot({ path: shot, animations: 'allow' });
                frames++;

                const baseline = join(baselineDir, name);
                if (values.update || !existsSync(baseline)) {
                    mkdirSync(join(baselineDir, id), { recursive: true });
                    if (!existsSync(baseline)) added.push(name);
                    writeFileSync(baseline, png);
                } else if (!readFileSync(baseline).equals(png)) {
                    changed.push(`${name} (${events[i]})`);
                }
            }
            await page.evaluate(() => {
                (window as unknown as { filming: boolean }).filming = false;
                document.getAnimations().forEach(anim => anim.finish());
            });
            await page.clock.runFor(ms + 50);
        }
        console.log(`${id}: ${events.filter((_, i) => durations[i] > 0).length} events filmed`);
    }
    await browser.close();
} finally {
    stopServer();
}

console.log(`\n${frames} frames saved to ${shotsDir}`);
if (added.length) console.log(`${added.length} new baselines in ${baselineDir}`);
if (changed.length && !values.update) {
    console.log(`\n${changed.length} frames differ from their baselines:\n  ${changed.join('\n  ')}`);
    console.log('Open /play/animations to look at them, then rerun with --update if the change is intended.');
    process.exit(1);
}
console.log(values.update ? 'Baselines updated.' : 'All frames match their baselines.');
