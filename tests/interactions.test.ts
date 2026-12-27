import { describe, expect, it } from 'vitest';
import { Sigil } from '@/lib/defs/sigils';
import { Scenario, scenario } from './harness';

// Interactions the sigil descriptions don't settle, with the rulings Justice confirmed.

const ringBell = (s: Scenario) => s.act(s.fight.turn.side, { type: 'bellRing' });

describe('Double Death', () => {
    it('with Unkillable, puts only one copy in your hand', async () => {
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

    it('with Corpse Eater, a sacrifice or hammer leaves the Corpse Eater in your hand', async () => {
        const start = () => scenario({ field: { player: ['necromancer', 'squirrel'] }, hands: { player: ['corpseMaggots', 'stoat'] } });
        const sacrificed = start();
        await sacrificed.act('player', { type: 'play', card: 1, lane: 1, sacs: [1] });
        expect(sacrificed.hand('player')).toEqual(['corpseMaggots', 'stoat']);
        await sacrificed.act('player', { type: 'play', card: sacrificed.fight.mustPlay.player!, lane: 1 });
        expect(sacrificed.printAt('player', 1)).toBe('stoat');

        const hammered = start();
        await hammered.act('player', { type: 'hammer', lane: 1 });
        expect(hammered.hand('player')).toEqual(['corpseMaggots', 'stoat']);
        expect(hammered.printAt('player', 1)).toBeNull();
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

    it('does not check when another card is played', async () => {
        const s = scenario({ hands: { player: ['squirrel'] }, field: { player: ['moxO', 'gemFiend'] } });
        await s.act('player', { type: 'hammer', lane: 0 });
        await s.act('player', { type: 'play', card: 0, lane: 3 });
        expect(s.printAt('player', 1)).toBe('gemFiend');
    });

    it('does not check at the end of the opponent\'s turn', async () => {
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
    it('on a killing blow heals as much as the target had left', async () => {
        const s = scenario({ field: { player: ['grizzly'], opposing: ['stoat'] } });
        s.addSigils('player', 0, 'vampiric');
        s.at('player', 0)!.state.health = 1;
        await ringBell(s);
        expect(s.at('player', 0)!.state.health).toBe(4);
    });

    it('still dies to Sharp Quills before it can heal', async () => {
        const s = scenario({ field: { player: ['grizzly'], opposing: ['urayuli'] } });
        s.addSigils('player', 0, 'vampiric');
        s.addSigils('opposing', 0, 'sharp');
        s.at('player', 0)!.state.health = 1;
        await ringBell(s);
        expect(s.printAt('player', 0)).toBeNull();
    });

    it('works the same when the opponent attacks', async () => {
        const s = scenario({ turn: 'opposing', field: { player: ['urayuli'], opposing: ['grizzly'] } });
        s.addSigils('opposing', 0, 'vampiric');
        s.addSigils('player', 0, 'sharp');
        s.at('opposing', 0)!.state.health = 1;
        await ringBell(s);
        expect(s.printAt('opposing', 0)).toBeNull();
    });
});

describe('Waterborne', () => {
    /** Attacks a submerged Urayuli with a Grizzly, giving each side extra sigils. */
    async function attackSubmerged({ attacker = [], submerged = [] }: { attacker?: Sigil[], submerged?: Sigil[] }) {
        const s = scenario({ field: { player: ['grizzly'], opposing: ['urayuli'] } });
        s.addSigils('player', 0, ...attacker);
        s.addSigils('opposing', 0, ...submerged);
        s.at('opposing', 0)!.state.flipped = true;
        await ringBell(s);
        expect(s.at('opposing', 0)?.state.health).toBe(7);
        expect(s.eventsOfType('attack')).toHaveLength(1);
        expect(s.fight.points.player).toBe(4);
        return s;
    }

    it('is not killed by Death Touch while submerged', async () => {
        await attackSubmerged({ attacker: ['deathTouch'] });
    });

    it('does not heal a Vampiric attacker while submerged', async () => {
        const s = await attackSubmerged({ attacker: ['vampiric'] });
        expect(s.eventsOfType('heal')).toHaveLength(0);
    });

    it('does not use its own Sharp Quills, Bees Within, Repulsive or Mighty Leap while submerged', async () => {
        const s = await attackSubmerged({ attacker: ['airborne'], submerged: ['sharp', 'beesWithin', 'voidDamage', 'mightyLeap'] });
        expect(s.at('player', 0)!.state.health).toBe(6);
        expect(s.hand('opposing')).toEqual([]);
    });

    it('is still hit by Energy Gun while submerged', async () => {
        const s = scenario({ field: { player: ['plasmaJimmy'], opposing: ['urayuli'] }, energy: { player: 1 } });
        s.at('opposing', 0)!.state.flipped = true;
        await s.act('player', { type: 'activate', lane: 0, sigil: 'activatedDealDamage' });
        expect(s.at('opposing', 0)!.state.health).toBe(6);
    });

    it('is still hit by Sharp Quills when it strikes while submerged', async () => {
        const s = scenario({ field: { player: ['grizzly'], opposing: ['urayuli'] } });
        s.addSigils('opposing', 0, 'sharp');
        s.at('player', 0)!.state.flipped = true;
        await s.run({ type: 'attack', from: ['player', 0], to: ['opposing', 0], damage: 1 });
        expect(s.at('player', 0)!.state.health).toBe(5);
        expect(s.fight.points).toEqual({ player: 0, opposing: 0 });
    });

    /** Moves a submerged Urayuli in front of a Sentry. */
    async function moveSubmergedToSentry(...sigils: Sigil[]) {
        const s = scenario({ field: { player: ['wolf'], opposing: [null, 'urayuli'] } });
        s.addSigils('player', 0, 'sentry', ...sigils);
        s.at('opposing', 1)!.state.flipped = true;
        await s.run({ type: 'move', from: ['opposing', 1], to: ['opposing', 0] });
        expect(s.fight.points).toEqual({ player: 0, opposing: 0 });
        return s;
    }

    it('is still hit by Sentry when it moves while submerged', async () => {
        const s = await moveSubmergedToSentry();
        expect(s.at('opposing', 0)!.state.health).toBe(6);
    });

    it('is killed by a Sentry with Death Touch when it moves while submerged', async () => {
        const s = await moveSubmergedToSentry('deathTouch');
        expect(s.printAt('opposing', 0)).toBeNull();
    });

    it('is still hit by Detonator while submerged', async () => {
        const s = scenario({ field: { player: ['wolf', 'explodeBot', 'urayuli'], opposing: [null, 'wolf'] } });
        for (const card of [s.at('player', 0), s.at('player', 2), s.at('opposing', 1)]) card!.state.flipped = true;
        await s.act('player', { type: 'hammer', lane: 1 });
        expect(s.printAt('player', 0)).toBeNull(); // Wolf is 3/2
        expect(s.at('player', 2)!.state.health).toBe(2);
        expect(s.printAt('opposing', 1)).toBeNull();
    });
});
