import { describe, expect, it } from 'vitest';
import { Scenario, scenario } from './harness';

// Interactions the sigil descriptions don't settle, with the rulings Justice confirmed.
// `it.fails` marks a ruling the engine doesn't follow yet: it passes while the bug is there,
// and should become a normal `it` once the engine is fixed.

const ringBell = (s: Scenario) => s.act(s.fight.turn.side, { type: 'bellRing' });

describe('Double Death', () => {
    // Bug: each death adds a copy, so you get two.
    it.fails('with Unkillable, puts only one copy in your hand', async () => {
        const s = scenario({ field: { player: ['necromancer', 'cockroach'] } });
        await s.act('player', { type: 'hammer', lane: 1 });
        expect(s.hand('player')).toEqual(['cockroach']);
    });

    it('with Detonator, explodes twice', async () => {
        const s = scenario({ field: { player: ['necromancer', null, 'explodeBot', 'urayuli'] } });
        await s.act('player', { type: 'hammer', lane: 2 });
        expect(s.eventsOfType('shoot').filter(e => e.to[1] === 3)).toHaveLength(2);
        expect(s.printAt('player', 3)).toBeNull();
    });

    it('with Many Lives, does nothing when the card is sacrificed', async () => {
        const s = scenario({ hands: { player: ['stoat'] }, field: { player: ['necromancer', 'cat'] } });
        await s.act('player', { type: 'play', card: 0, lane: 2, sacs: [1] });
        await s.act('player', { type: 'play', card: 0, lane: 2 });
        expect(s.eventsOfType('perish')).toHaveLength(0);
        expect(s.printAt('player', 1)).toBe('cat');
    });

    it('with Corpse Eater, the Corpse Eater takes the space after the second death', async () => {
        const s = scenario({
            turn: 'opposing',
            hands: { player: ['corpseMaggots'] },
            field: { player: ['squirrel', 'necromancer'], opposing: ['wolf'] },
        });
        await ringBell(s);
        expect(s.printAt('player', 0)).toBe('corpseMaggots');
        expect(s.fight.players.player.bones).toBe(2);
    });
});

describe('Unkillable', () => {
    it('returns to your hand when sacrificed', async () => {
        const s = scenario({ hands: { player: ['stoat'] }, field: { player: ['cockroach'] } });
        await s.act('player', { type: 'play', card: 0, lane: 1, sacs: [0] });
        await s.act('player', { type: 'play', card: 0, lane: 1 });
        expect(s.hand('player')).toEqual(['cockroach']);
    });
});

describe('Double Strike', () => {
    it('hits the opponent directly with the second strike after killing the blocker', async () => {
        const s = scenario({ field: { player: ['direWolf'], opposing: ['stoat'] } });
        s.at('opposing', 0)!.state.health = 2;
        await ringBell(s);
        expect(s.printAt('opposing', 0)).toBeNull();
        expect(s.fight.points.player).toBe(2);
    });
});

describe('Burrower', () => {
    it('moves twice to block both Bifurcated strikes, taking both hits', async () => {
        const s = scenario({ field: { player: [null, 'mantis'], opposing: [null, null, null, 'mole'] } });
        await ringBell(s);
        expect(s.printAt('opposing', 2)).toBe('mole');
        expect(s.at('opposing', 2)!.state.health).toBe(2);
        expect(s.fight.points.player).toBe(0);
    });
});

// Ruling (from the wiki): it only checks at the start of its owner's turn, at the end of its
// owner's turn after attacks, and when it is played.
describe('Gem Dependant', () => {
    it('survives until the end of the turn after the last Mox leaves', async () => {
        const s = scenario({ field: { player: ['moxO', 'gemFiend'] } });
        await s.act('player', { type: 'hammer', lane: 0 });
        expect(s.printAt('player', 1)).toBe('gemFiend');
    });

    it('perishes at the start of its owner\'s turn without a Mox', async () => {
        const s = scenario({ turn: 'opposing', field: { player: [null, 'gemFiend'] } });
        await ringBell(s);
        expect(s.printAt('player', 1)).toBeNull();
    });

    it('perishes when played without a Mox', async () => {
        const s = scenario({ hands: { player: ['magePupil'] } });
        await s.act('player', { type: 'play', card: 0, lane: 1 });
        expect(s.printAt('player', 1)).toBeNull();
    });

    // Bug: it checks whenever any card is played, not just itself.
    it.fails('does not check when another card is played', async () => {
        const s = scenario({ hands: { player: ['squirrel'] }, field: { player: ['moxO', 'gemFiend'] } });
        await s.act('player', { type: 'hammer', lane: 0 });
        await s.act('player', { type: 'play', card: 0, lane: 3 });
        expect(s.printAt('player', 1)).toBe('gemFiend');
    });

    // Bug: it checks at the end of every turn, not just its owner's.
    it.fails('does not check at the end of the opponent\'s turn', async () => {
        const s = scenario({ field: { opposing: [null, 'gemFiend'] } });
        await ringBell(s);
        const types = s.events.map(e => e.type === 'phase' ? `phase:${e.phase}` : e.type);
        expect(types.indexOf('perish')).toBeGreaterThan(types.lastIndexOf('phase:pre-turn'));
    });
});

describe('scale', () => {
    it('drops damage past the 5-point lead when a life is lost', async () => {
        const s = scenario({ field: { player: ['urayuli'] } });
        await ringBell(s);
        expect(s.fight.players.opposing.deaths).toBe(1);
        expect(s.fight.points).toEqual({ player: 0, opposing: 0 });
    });
});

describe('Vampiric', () => {
    // Ruling: a killing blow heals only as much health as the target had left.
    // Bug: it reads the target's health after the hit, so a killing blow heals nothing.
    it.fails('on a killing blow heals as much as the target had left', async () => {
        const s = scenario({ field: { player: ['grizzly'], opposing: ['stoat'] } });
        s.addSigils('player', 0, 'vampiric');
        s.at('player', 0)!.state.health = 1;
        await ringBell(s);
        expect(s.at('player', 0)!.state.health).toBe(4);
    });
});
