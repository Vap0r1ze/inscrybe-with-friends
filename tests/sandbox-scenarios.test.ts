import { describe, expect, it } from 'vitest';
import { scenarios } from '@/components/sandbox/scenarios';
import { reelFromScenario } from '@/components/sandbox/reels';
import { findExample } from '@/components/sandbox/examples';
import { eventPresentation } from '@/hooks/eventPresentation';
import { Event } from '@/lib/engine/Events';

/** Events no move can produce yet, so no scenario can show them. */
const UNREACHABLE: Event['type'][] = ['points'];

describe('animation sandbox scenarios', () => {
    it('all run, and each plays at least one event', async () => {
        for (const def of scenarios) {
            const reel = await reelFromScenario(def);
            expect(reel.events.length, def.id).toBeGreaterThan(0);
        }
    });

    it('have unique ids', () => {
        expect(new Set(scenarios.map(s => s.id)).size).toBe(scenarios.length);
    });

    it('show every event type between them', async () => {
        const seen = new Set<string>();
        for (const def of scenarios) for (const event of (await reelFromScenario(def)).events) seen.add(event.type);
        const missing = Object.keys(eventPresentation).filter(type => !seen.has(type) && !UNREACHABLE.includes(type as Event['type']));
        expect(missing, 'add a scenario that produces these').toEqual([]);
    });

    it('can find a random-game example of an event', async () => {
        const reel = await findExample({ kind: 'event', type: 'perish' });
        expect(reel?.events.some(e => e.type === 'perish')).toBe(true);
    });
});
