import { describe, expect, it } from 'vitest';
import { reelFromScenario } from '@/components/sandbox/reels';
import { ANIMATED_EVENTS, findExample } from '@/components/sandbox/examples';

describe('animation sandbox', () => {
    it('finds a random-game example of every animated event', async () => {
        for (const type of ANIMATED_EVENTS) {
            const reel = await findExample(type);
            expect(reel?.events.some(e => e.type === type), type).toBe(true);
        }
    });

    it('skips to the next example', async () => {
        const [first, second] = [await findExample('perish'), await findExample('perish', 1)];
        expect(second?.id).not.toBe(first?.id);
    });

    it('plays a custom board', async () => {
        const reel = await reelFromScenario({
            id: 'custom', name: 'Custom board', action: 'Ring the bell',
            board: { field: { player: [null, 'grizzly', null, null], opposing: [null, 'sparrow', null, null] } },
            run: s => s.act('player', { type: 'bellRing' }),
        });
        expect(reel.events.some(e => e.type === 'attack')).toBe(true);
    });
});
