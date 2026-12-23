import { describe, expect, it } from 'vitest';
import { rulesets } from '@/lib/defs/prints';
import { getMaxHealth } from '@/lib/engine/Card';
import { Scenario, scenario } from './harness';

const stats = (s: Scenario) => s.fight.hands.player.map(({ state }) => [state.power, state.health]);
const hammer = (s: Scenario, lane: number) => s.act('player', { type: 'hammer', lane });
const replay = (s: Scenario, lane: number) =>
    s.run({ type: 'play', card: s.fight.hands.player[0], pos: ['player', lane], fromHand: ['player', 0] });

function ouroborosScenario(field: (string | null)[]) {
    const s = scenario({ field: { player: field } });
    s.fight.opts.hammersPerTurn = -1;
    return s;
}

describe('growsOnDeath (Ouroboros)', () => {
    it('gains 1 power and 1 health every time it perishes', async () => {
        const s = ouroborosScenario(['ouroboros']);
        for (const n of [2, 3, 4]) {
            await hammer(s, 0);
            expect(stats(s)).toEqual([[n, n]]);
            expect(s.fight.hands.player[0].state.growth).toEqual([n - 1, n - 1]);
            await replay(s, 0);
        }
    });

    it('does not keep damage or other stat changes', async () => {
        const s = ouroborosScenario(['ouroboros']);
        await hammer(s, 0);
        await replay(s, 0);
        await s.run({ type: 'stats', pos: ['player', 0], power: 6, health: 1 });
        await hammer(s, 0);
        expect(stats(s)).toEqual([[3, 3]]);
    });

    it('grows once with Double Death', async () => {
        const s = ouroborosScenario(['ouroboros', 'necromancer']);
        await hammer(s, 0);
        expect(stats(s)).toEqual([[2, 2]]);
    });

    it('counts each Ouroboros on its own', async () => {
        const s = ouroborosScenario(['ouroboros', 'ouroboros']);
        await hammer(s, 0);
        await replay(s, 0);
        await hammer(s, 0);
        await hammer(s, 1);
        expect(stats(s)).toEqual([[3, 3], [2, 2]]);
    });

    it('keeps its growth on a Fecundity copy, without growing', async () => {
        const s = ouroborosScenario(['ouroboros']);
        await hammer(s, 0);
        s.fight.hands.player[0].state.sigils.push('drawCopy');
        await replay(s, 0);
        expect(stats(s)).toEqual([[2, 2]]);
    });

    it('leaves other Unkillable cards alone', async () => {
        const s = ouroborosScenario(['cockroach']);
        await hammer(s, 0);
        const [before] = stats(s);
        await replay(s, 0);
        await hammer(s, 0);
        expect(stats(s)).toEqual([before]);
    });
});

describe('getMaxHealth', () => {
    it('counts Enlarge, and stays put when the card is damaged', async () => {
        const s = scenario({ field: { player: ['gourmage'], opposing: ['grizzly'] }, bones: { player: 9 } });
        const { prints } = rulesets[s.fight.opts.ruleset];
        const before = prints.gourmage.health;
        await s.act('player', { type: 'activate', lane: 0, sigil: 'activatedStatsUp' });
        await s.run({ type: 'shoot', from: ['opposing', 0], to: ['player', 0], damage: 1 });
        const { state } = s.at('player', 0)!;
        expect(state.health).toBe(before);
        expect(getMaxHealth(prints.gourmage, state)).toBe(before + 1);
    });
});
