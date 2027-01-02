import { describe, expect, it } from 'vitest';
import { getDeckProblems } from '@/lib/defs/deckRules';
import { rulesets } from '@/lib/defs/prints';
import { Sigil, sigilInfos, sigils } from '@/lib/defs/sigils';
import { rescryptedSigils } from '@/lib/defs/sigils/rescrypted';
import { traits } from '@/lib/defs/traits';
import { FieldPos } from '@/lib/engine/Card';
import { DeckCards } from '@/lib/engine/Deck';
import { PickOverlaySprites } from '@/lib/spritesheets/pickOverlays';
import { Event, settleEvent } from '@/lib/engine/Events';
import { FIGHT_SIDES, Fight, FightSide, createFight, translateFight } from '@/lib/engine/Fight';
import { createFightHost, createTick, upgradeHost } from '@/lib/engine/Host';
import { startGame, translatePacket } from '@/lib/engine/Tick';
import { getLegalMoves } from '@/lib/engine/moves';
import { shuffleDecks } from '@/lib/engine/random';
import { defaultFightOptions, describeChanges, getDefaultSettings } from '@/lib/gameSettings';
import { clone } from '@/lib/utils';
import { Scenario, ScenarioOpts, scenario as anyScenario } from './harness';
import { checkInvariants } from './invariants';
import { playRandomGame } from './random-games';

const RULESET = rulesets.rescrypted;
const scenario = (opts: ScenarioOpts = {}) => anyScenario({ ruleset: 'rescrypted', ...opts });
const ringBell = (s: Scenario) => s.act(s.fight.turn.side, { type: 'bellRing' });
const lanes = (s: Scenario, side: FightSide) => s.fight.field[side].map(card => card?.print ?? null);
const stats = (s: Scenario, side: FightSide, lane: number) => [s.powerAt(side, lane), s.at(side, lane)?.state.health];
const sigilsAt = (s: Scenario, side: FightSide, lane: number) => s.at(side, lane)!.state.sigils;
const strike = (s: Scenario, from: FieldPos, to: FieldPos, damage?: number) => s.run({ type: 'attack', from, to, damage });
const shoot = (s: Scenario, from: FieldPos, to: FieldPos, damage: number) => s.run({ type: 'shoot', from, to, damage });
const kill = (s: Scenario, side: FightSide, lane: number) => s.run({ type: 'perish', pos: [side, lane], cause: 'attack' });
const targets = (s: Scenario) => {
    const req = s.host.waitingFor?.req;
    return req?.type === 'pick' ? req.targets : null;
};
const pick = (s: Scenario, target: FieldPos) => {
    const { sigil, req } = s.host.waitingFor!;
    if (req.type === 'pick') {
        expect(PickOverlaySprites.sprites).toHaveProperty(sigil);
        expect(PickOverlaySprites.sprites).toHaveProperty(`${sigil}Hover`);
    }
    const idx = targets(s)!.findIndex(([side, lane]) => side === target[0] && lane === target[1]);
    return s.respond(s.host.waitingFor!.side, { type: 'pick', idx });
};

const tested = new Set<string>();
const sigil = (id: keyof typeof rescryptedSigils, fn: () => void) => {
    tested.add(id);
    describe(`${sigilInfos[id].name} (${id}): "${sigilInfos[id].description}"`, fn);
};
const withSigil = (id: Sigil, opts: ScenarioOpts) => {
    const s = scenario(opts);
    const lane = s.fight.field.player.findIndex(Boolean);
    s.addSigils('player', lane, id);
    return s;
};

sigil('brittleTurnEnd', () => {
    it('perishes at the end of its owner\'s turn, even if it never struck', async () => {
        const s = scenario({ field: { player: ['skeleton'] } });
        s.at('player', 0)!.state.power = 0;
        await ringBell(s);
        expect(s.printAt('player', 0)).toBeNull();
    });

    it('survives the opponent\'s turn', async () => {
        const s = scenario({ turn: 'opposing', field: { player: ['skeleton'] } });
        await ringBell(s);
        expect(s.printAt('player', 0)).toBe('skeleton');
    });

    it('perishes itself after Hefty has moved it', async () => {
        const s = scenario({ field: { player: ['stoat', 'skeleton'] } });
        s.addSigils('player', 0, 'strafePush');
        await ringBell(s);
        expect(lanes(s, 'player')).toEqual([null, 'stoat', null, null]);
    });
});

sigil('detonatorCombat', () => {
    const board = () => scenario({ field: { player: ['stoat', 'explodeBot', 'grizzly'], opposing: [null, 'moleMan'] } });

    it('hurts adjacent and opposing cards when it perishes by combat', async () => {
        const s = board();
        await kill(s, 'player', 1);
        expect(lanes(s, 'player')).toEqual([null, null, null, null]);
        expect(s.at('opposing', 1)!.state.health).toBe(1);
    });

    it.each(['sac', 'hammer'] as const)('does nothing on %s', async cause => {
        const s = board();
        await s.run({ type: 'perish', pos: ['player', 1], cause });
        expect(lanes(s, 'player')).toEqual(['stoat', null, 'grizzly', null]);
    });
});

sigil('conduitKeepEnergy', () => {
    const play = async (field: (string | null)[]) => {
        const s = scenario({ field: { player: field }, hands: { player: ['automaton'] }, energy: { player: 6 } });
        await s.act('player', { type: 'play', card: 0, lane: 1 });
        return s.fight.players.player.energy[0];
    };
    it('keeps energy while part of a circuit', async () => expect(await play(['conduitEnergy', null, 'nullConduit'])).toBe(6));
    it('does nothing on its own', async () => expect(await play(['conduitEnergy'])).toBe(3));
});

sigil('armored', () => {
    it('blocks one strike, and Death Touch with it', async () => {
        const s = withSigil('armored', { field: { player: ['stoat'], opposing: ['adder'] } });
        await strike(s, ['opposing', 0], ['player', 0]);
        expect(s.at('player', 0)!.state).toMatchObject({ health: 2, sigils: [] });
        await strike(s, ['opposing', 0], ['player', 0]);
        expect(s.printAt('player', 0)).toBeNull();
    });

    it('blocks Detonator, Sharp Quills and Sentry', async () => {
        const s = withSigil('armored', { field: { player: ['stoat', 'explodeBot'] } });
        await kill(s, 'player', 1);
        expect(s.at('player', 0)!.state.health).toBe(2);

        const quills = withSigil('armored', { field: { player: ['stoat'], opposing: ['porcupine'] } });
        await strike(quills, ['player', 0], ['opposing', 0]);
        expect(quills.at('player', 0)!.state).toMatchObject({ health: 2, sigils: [] });

        const sentry = withSigil('armored', { field: { player: ['stoat'], opposing: [null, 'sentryBot'] } });
        await sentry.run({ type: 'move', from: ['player', 0], to: ['player', 1] });
        expect(sentry.at('player', 1)!.state).toMatchObject({ health: 2, sigils: [] });
    });

    it('does not block Brittle', async () => {
        const s = withSigil('armored', { field: { player: ['skeleton'] } });
        await ringBell(s);
        expect(s.printAt('player', 0)).toBeNull();
    });

    it('is not used up by a strike that Repulsive stops, or that flies over', async () => {
        const s = withSigil('armored', { field: { player: ['stoat'], opposing: ['hawk'] } });
        await strike(s, ['opposing', 0], ['player', 0]);
        s.addSigils('player', 0, 'voidDamage');
        s.at('opposing', 0)!.state.sigils = [];
        await strike(s, ['opposing', 0], ['player', 0]);
        expect(sigilsAt(s, 'player', 0)).toContain('armored');
    });
});

sigil('looseLimb', () => {
    it('moves away and leaves a Chime to take the damage, once', async () => {
        const s = withSigil('looseLimb', { field: { player: ['stoat'], opposing: ['grizzly'] } });
        await strike(s, ['opposing', 0], ['player', 0]);
        expect(lanes(s, 'player')).toEqual([null, 'stoat', null, null]);
        expect(s.at('player', 1)!.state).toMatchObject({ health: 2, sigils: [] });
        const chime = s.events.find(event => event.type === 'play');
        expect(chime).toMatchObject({ pos: ['player', 0], card: { print: 'chime' } });
        await strike(s, ['opposing', 0], ['player', 1]);
        expect(s.printAt('player', 1)).toBeNull();
    });

    it('leaves a Ninja free to strike back at a Salmon', async () => {
        const s = scenario({ ruleset: 'rescrypted', turn: 'opposing', field: { player: [null, null, 'ninja'], opposing: [null, null, 'salmon'] } });
        await s.act('opposing', { type: 'bellRing' });
        expect(lanes(s, 'player')).toEqual([null, null, null, 'ninja']);
        expect(lanes(s, 'opposing')).toEqual([null, null, null, null]);
        expect(s.fight.points).toEqual({ player: 0, opposing: 0 });
    });

    it('leaves a Chime to take a shot', async () => {
        const s = withSigil('looseLimb', { field: { player: ['stoat'], opposing: ['grizzly'] } });
        await s.run({ type: 'shoot', from: ['opposing', 0], to: ['player', 0], damage: 1 });
        expect(lanes(s, 'player')).toEqual([null, 'stoat', null, null]);
        expect(s.at('player', 1)!.state.health).toBe(2);
    });

    it('takes the damage with nowhere to go', async () => {
        const s = withSigil('looseLimb', { field: { player: ['grizzly', 'stoat'], opposing: ['stoat'] } });
        await strike(s, ['opposing', 0], ['player', 0]);
        expect(s.at('player', 0)!.state).toMatchObject({ health: 4, sigils: ['looseLimb'] });
    });
});

sigil('activatedReflect', () => {
    it('pays energy to start deflecting, once at a time', async () => {
        const s = withSigil('activatedReflect', { field: { player: ['stoat'] }, energy: { player: 6 } });
        await s.act('player', { type: 'activate', lane: 0, sigil: 'activatedReflect' });
        expect(s.fight.players.player.energy[0]).toBe(3);
        expect(sigilsAt(s, 'player', 0)).toContain('deflecting');
        expect(getLegalMoves(s.fight, 'player')).not.toContainEqual(expect.objectContaining({ action: expect.objectContaining({ type: 'activate' }) }));
        await expect(s.act('player', { type: 'activate', lane: 0, sigil: 'activatedReflect' })).rejects.toThrow('already');
    });
});

sigil('deflecting', () => {
    it('sends one strike back', async () => {
        const s = withSigil('deflecting', { field: { player: ['stoat'], opposing: ['grizzly'] } });
        await strike(s, ['opposing', 0], ['player', 0]);
        expect(s.at('player', 0)!.state).toMatchObject({ health: 2, sigils: [] });
        expect(s.at('opposing', 0)!.state.health).toBe(1);
    });
});

sigil('valuable', () => {
    it('makes the card that created it strike back', async () => {
        const s = scenario({ hands: { player: ['theDaus'] }, field: { player: ['stoat', null, null, 'stoat'], opposing: [null, null, 'grizzly'] } });
        await s.act('player', { type: 'play', card: 0, lane: 1, sacs: [0, 3] });
        await s.act('player', { type: 'play', card: 0, lane: 1 });
        expect(lanes(s, 'player')).toEqual(['chime', 'theDaus', 'chime', null]);
        await strike(s, ['opposing', 2], ['player', 2]);
        expect(s.at('opposing', 2)!.state.health).toBe(3);
    });

    it('does nothing without one', async () => {
        const s = withSigil('valuable', { field: { player: ['grizzly'], opposing: ['stoat'] } });
        await strike(s, ['opposing', 0], ['player', 0]);
        expect(s.at('opposing', 0)!.state.health).toBe(2);
    });
});

sigil('swapper', () => {
    it('trades power and health after damage', async () => {
        const s = withSigil('swapper', { field: { player: ['riverSnapper'], opposing: ['stoat'] } });
        await strike(s, ['opposing', 0], ['player', 0]);
        expect(stats(s, 'player', 0)).toEqual([5, 1]);
        const next = withSigil('swapper', { field: { player: ['riverSnapper'], opposing: ['stoat'] } });
        await shoot(next, ['opposing', 0], ['player', 0], 2);
        expect(stats(next, 'player', 0)).toEqual([4, 1]);
    });

    it('perishes if it had no power', async () => {
        const s = withSigil('swapper', { field: { player: ['moleMan'], opposing: ['stoat'] } });
        await strike(s, ['opposing', 0], ['player', 0]);
        expect(s.printAt('player', 0)).toBeNull();
    });
});

sigil('nutty', () => {
    it('gives a Squirrel for each power instead of damage', async () => {
        const s = withSigil('nutty', { field: { player: ['ratKing', 'stoat'], opposing: ['grizzly'] } });
        await ringBell(s);
        expect(s.hand('player')).toEqual(['squirrel', 'squirrel']);
        expect(s.at('opposing', 0)!.state.health).toBe(5);
        expect(s.fight.points.player).toBe(1);
    });
});

sigil('areaOfEffect', () => {
    it('strikes its neighbors and three opposing spaces', async () => {
        const s = scenario({ field: { player: ['grizzly', 'stoat', 'grizzly'], opposing: ['grizzly', 'grizzly', null] } });
        s.addSigils('player', 1, 'areaOfEffect');
        await s.run({ type: 'triggerAttack', pos: ['player', 1] });
        expect([0, 2].map(lane => s.at('player', lane)!.state.health)).toEqual([4, 4]);
        expect([0, 1].map(lane => s.at('opposing', lane)!.state.health)).toEqual([4, 4]);
        expect(s.fight.points).toEqual({ player: 1, opposing: 0 });
    });

    it('never hits its owner through an empty space', async () => {
        const s = withSigil('areaOfEffect', { field: { player: [null, 'stoat'] } });
        await s.run({ type: 'triggerAttack', pos: ['player', 1] });
        expect(s.fight.points).toEqual({ player: 3, opposing: 0 });
    });
});

sigil('alert', () => {
    it('grows when a card is played, moved or pushed across from it', async () => {
        const s = withSigil('alert', { field: { player: [null, 'stoat'], opposing: ['squirrel'] }, hands: { opposing: ['squirrel'] } });
        await s.run({ type: 'move', from: ['opposing', 0], to: ['opposing', 1] });
        expect(stats(s, 'player', 1)).toEqual([2, 3]);
        await s.run({ type: 'move', from: ['opposing', 1], to: ['opposing', 0] }, { type: 'push', from: ['opposing', 0], dx: 1 });
        expect(stats(s, 'player', 1)).toEqual([3, 4]);
        await s.run({ type: 'perish', pos: ['opposing', 1], cause: 'sac' }, { type: 'play', pos: ['opposing', 1], card: s.fight.hands.opposing[0], fromHand: ['opposing', 0] });
        expect(stats(s, 'player', 1)).toEqual([4, 5]);
    });
});

sigil('freakout', () => {
    it('attacks once when any friendly card moves, itself included', async () => {
        const s = withSigil('freakout', { field: { player: ['stoat', 'wolf'] } });
        await s.run({ type: 'move', from: ['player', 1], to: ['player', 2] });
        expect(s.fight.points.player).toBe(1);
        await s.run({ type: 'move', from: ['player', 0], to: ['player', 1] });
        expect(s.fight.points.player).toBe(2);
        await s.run({ type: 'push', from: ['player', 2], dx: 1 });
        expect(s.fight.points.player).toBe(3);
        await s.run({ type: 'push', from: ['player', 1], dx: 1 });
        expect(s.fight.points.player).toBe(4);
    });

    it('attacks when it strafes with a sigil from Will O\' The Wisp', async () => {
        const s = scenario({ field: { player: ['willOTheWisp'] }, hands: { player: ['meercat'] } });
        await kill(s, 'player', 0);
        await s.run({ type: 'play', pos: ['player', 0], card: s.fight.hands.player[0], fromHand: ['player', 0] });
        await ringBell(s);
        expect(lanes(s, 'player')).toEqual([null, 'meercat', null, null]);
        expect(s.fight.points.player).toBe(2);
    });
});

sigil('onCue', () => {
    it('adds 1 damage per adjacent attack, without setting off another', async () => {
        const s = scenario({ field: { player: ['stoat', 'mole', 'mole'], opposing: [null, 'riverSnapper', 'riverSnapper'] } });
        s.addSigils('player', 1, 'onCue');
        s.addSigils('player', 2, 'onCue');
        await strike(s, ['player', 0], ['opposing', 0]);
        expect([1, 2].map(lane => s.at('opposing', lane)!.state.health)).toEqual([5, 6]);
    });
});

sigil('invigorator', () => {
    it('gives power to every card that has none, on both sides', () => {
        const s = withSigil('invigorator', { field: { player: ['stoat', 'mole'], opposing: ['mole', 'wolf'] } });
        expect([s.powerAt('player', 0), s.powerAt('player', 1), s.powerAt('opposing', 0), s.powerAt('opposing', 1)]).toEqual([1, 1, 1, 3]);
    });
});

sigil('blackHole', () => {
    it('takes the opposing card at the end of the opponent\'s turn only', async () => {
        const s = withSigil('blackHole', { field: { player: ['moleMan'], opposing: ['mole', 'mole'] } });
        await ringBell(s);
        expect(s.printAt('opposing', 0)).toBe('mole');
        await ringBell(s);
        expect(lanes(s, 'opposing')).toEqual([null, 'mole', null, null]);
    });
});

sigil('shackler', () => {
    it('lets its owner choose any other card when played', async () => {
        const s = scenario({ hands: { player: ['squirrel'] }, field: { player: [null, 'stoat'], opposing: ['wolf'] } });
        s.fight.hands.player[0].state.sigils.push('shackler');
        await s.act('player', { type: 'play', card: 0, lane: 0 });
        expect(targets(s)).toEqual([['player', 1], ['opposing', 0]]);
        await pick(s, ['opposing', 0]);
        expect(sigilsAt(s, 'opposing', 0)).toEqual(['shackled']);
    });

    it('asks nothing alone on the board', async () => {
        const s = scenario({ hands: { player: ['squirrel'] } });
        s.fight.hands.player[0].state.sigils.push('shackler');
        await s.act('player', { type: 'play', card: 0, lane: 0 });
        expect(s.host.waitingFor).toBeNull();
    });
});

sigil('shackled', () => {
    it('stops one turn of strikes', async () => {
        const s = withSigil('shackled', { field: { player: ['stoat'] } });
        await ringBell(s);
        expect(s.fight.points.player).toBe(0);
        expect(sigilsAt(s, 'player', 0)).toEqual([]);
    });

    it('lasts through the other side\'s turn', async () => {
        const s = withSigil('shackled', { turn: 'opposing', field: { player: ['stoat'] } });
        await ringBell(s);
        expect(sigilsAt(s, 'player', 0)).toEqual(['shackled']);
    });
});

sigil('mageArmor', () => {
    it('armors the chosen card', async () => {
        const s = scenario({ hands: { player: ['squirrel'] }, field: { player: [null, 'stoat'] } });
        s.fight.hands.player[0].state.sigils.push('mageArmor');
        await s.act('player', { type: 'play', card: 0, lane: 0 });
        await pick(s, ['player', 1]);
        expect(sigilsAt(s, 'player', 1)).toEqual(['armored']);
    });
});

for (const [id, given] of [['stenchLatch', 'stinky'], ['burialLatch', 'boneDigger'], ['shieldLatch', 'armored'], ['skyLatch', 'airborne']] as const) {
    sigil(id, () => {
        it(`gives ${given} to the chosen card when it perishes`, async () => {
            const s = withSigil(id, { field: { player: ['squirrel', 'stoat'], opposing: ['wolf'] } });
            await s.act('player', { type: 'hammer', lane: 0 });
            expect(targets(s)).toEqual([['player', 1], ['opposing', 0]]);
            await pick(s, ['opposing', 0]);
            expect(sigilsAt(s, 'opposing', 0)).toEqual([given]);
        });
    });
}

describe('several choices at once', () => {
    it('asks for each in turn, with the board as it is by then', async () => {
        const s = scenario({ field: { player: ['squirrel', 'squirrel'], opposing: ['wolf'] } });
        s.addSigils('player', 0, 'stenchLatch');
        s.addSigils('player', 0, 'vindictive');
        s.at('player', 0)!.state.power = 2;
        await kill(s, 'player', 0);
        await pick(s, ['player', 1]);
        expect(sigilsAt(s, 'player', 1)).toEqual(['stinky']);
        expect(targets(s)).toHaveLength(2);
        await pick(s, ['opposing', 0]);
        expect(s.host.waitingFor).toBeNull();
        expect(s.printAt('opposing', 0)).toBeNull();
    });

    it('works between sacrifices and the card they pay for', async () => {
        const s = scenario({ hands: { player: ['adder'] }, field: { player: ['stoat', 'stoat', 'mole'] } });
        s.addSigils('player', 0, 'skyLatch');
        await s.act('player', { type: 'play', card: 0, lane: 0, sacs: [0, 1] });
        expect(s.host.waitingFor).not.toBeNull();
        await pick(s, ['player', 2]);
        await s.act('player', { type: 'play', card: 0, lane: 0 });
        expect(lanes(s, 'player')).toEqual(['adder', null, 'mole', null]);
    });

    it('lets the owner choose on the opponent\'s turn, and sees its own side of the board', async () => {
        const s = scenario({ field: { player: ['wolf', 'stoat'], opposing: ['squirrel', 'mole'] } });
        s.addSigils('opposing', 0, 'shieldLatch');
        const settled = await ringBell(s);
        expect(s.host.waitingFor?.side).toBe('opposing');
        const seen = translatePacket({ settled }, 'opposing').settled.find(event => event.type === 'request');
        expect(seen?.req).toMatchObject({ targets: [['opposing', 0], ['opposing', 1], ['player', 1]] });
        expect(translateFight(s.fight, 'opposing').waitingFor?.req).toEqual(seen?.req);
        const given = await pick(s, ['opposing', 1]);
        expect(translatePacket({ settled: given }, 'opposing').settled.find(event => event.type === 'newSigil')?.pos).toEqual(['field', ['player', 1]]);
    });
});

sigil('vindictive', () => {
    it('strikes a chosen card with the power it had', async () => {
        const s = withSigil('vindictive', { field: { player: ['stoat', 'mole'], opposing: ['wolf', 'grizzly'] } });
        s.addSigils('player', 1, 'leader');
        await kill(s, 'player', 0);
        await pick(s, ['opposing', 1]);
        expect(s.at('opposing', 1)!.state.health).toBe(3);
    });
});

sigil('loaded', () => {
    const decks = { player: { main: Array(6).fill('stoat') } };
    it('draws 4 cards by combat', async () => {
        const s = withSigil('loaded', { field: { player: ['mole'] }, decks });
        await kill(s, 'player', 0);
        expect(s.hand('player')).toHaveLength(4);
    });
    it('draws none when hammered', async () => {
        const s = withSigil('loaded', { field: { player: ['mole'] }, decks });
        await s.act('player', { type: 'hammer', lane: 0 });
        expect(s.hand('player')).toEqual([]);
    });
});

sigil('fullOfOil', () => {
    it('gives 2 health to the cards around it by combat', async () => {
        const s = scenario({ field: { player: ['stoat', 'mole', 'stoat'], opposing: ['wolf', 'wolf'] } });
        s.addSigils('player', 1, 'fullOfOil');
        await kill(s, 'player', 1);
        expect([s.at('player', 0), s.at('player', 2), s.at('opposing', 1), s.at('opposing', 0)].map(card => card!.state.health)).toEqual([4, 4, 4, 2]);
    });
});

sigil('giftBearer', () => {
    it('draws a card however it perishes', async () => {
        const s = withSigil('giftBearer', { field: { player: ['mole'] }, decks: { player: { main: ['stoat'] } } });
        await s.act('player', { type: 'hammer', lane: 0 });
        expect(s.hand('player')).toEqual(['stoat']);
    });
});

sigil('scavenger', () => {
    it('gives a bone for opposing deaths only', async () => {
        const s = withSigil('scavenger', { field: { player: ['stoat'], opposing: ['mole'] } });
        await kill(s, 'opposing', 0);
        expect(s.fight.players.player.bones).toBe(1);
    });
});

sigil('heartyOffering', () => {
    it('is worth its health in blood', async () => {
        const s = withSigil('heartyOffering', { hands: { player: ['adder'] }, field: { player: ['meatbot'] } });
        await s.act('player', { type: 'play', card: 0, lane: 0, sacs: [0] });
        await s.act('player', { type: 'play', card: 0, lane: 0 });
        expect(s.printAt('player', 0)).toBe('adder');
    });
});

sigil('ironGut', () => {
    it('can be paid for with cards that can\'t be sacrificed', async () => {
        const s = scenario({ hands: { player: ['stoat', 'stoat'] }, field: { player: ['moxB'] } });
        await expect(s.act('player', { type: 'play', card: 0, lane: 0, sacs: [0] })).rejects.toThrow('cannot be sacrificed');
        s.fight.hands.player[1].state.sigils.push('ironGut');
        expect(getLegalMoves(s.fight, 'player').filter(move => move.type === 'action' && move.action.type === 'play'))
            .toEqual([{ type: 'action', action: { type: 'play', card: 1, lane: 0, sacs: [0] } }]);
        await s.act('player', { type: 'play', card: 1, lane: 0, sacs: [0] });
        expect(s.fight.mustPlay.player).toBe(1);
    });
});

sigil('activatedSacrificeGems', () => {
    it('gives every gem until its owner\'s next turn', async () => {
        const s = withSigil('activatedSacrificeGems', { hands: { player: ['masterOB'] }, field: { player: ['squirrel', 'mole'] } });
        await s.act('player', { type: 'activate', lane: 0, sigil: 'activatedSacrificeGems' });
        expect(s.printAt('player', 0)).toBeNull();
        expect(getLegalMoves(s.fight, 'player').some(move => move.type === 'action' && move.action.type === 'play')).toBe(true);
        await ringBell(s);
        expect(s.fight.players.player.gems).toBe(7);
        await ringBell(s);
        expect(s.fight.players.player.gems).toBeUndefined();
        await expect(s.act('player', { type: 'play', card: 0, lane: 0 })).rejects.toThrow('gem');
    });
});

sigil('activatedSacrificeHealth', () => {
    it('gives its life for 2 health', async () => {
        const s = withSigil('activatedSacrificeHealth', { field: { player: ['squirrel', 'stoat'] } });
        await s.act('player', { type: 'activate', lane: 0, sigil: 'activatedSacrificeHealth' });
        await pick(s, ['player', 1]);
        expect(lanes(s, 'player')).toEqual([null, 'stoat', null, null]);
        expect(s.at('player', 1)!.state.health).toBe(4);
    });

    it('can\'t be used alone', async () => {
        const s = withSigil('activatedSacrificeHealth', { field: { player: ['squirrel'] } });
        await expect(s.act('player', { type: 'activate', lane: 0, sigil: 'activatedSacrificeHealth' })).rejects.toThrow('no other card');
    });
});

sigil('broodParasite', () => {
    it('fills the opposing space if it is empty', async () => {
        for (const [opposing, after] of [[[], 'brokenEgg'], [['wolf'], 'wolf']] as const) {
            const s = scenario({ hands: { player: ['squirrel'] }, field: { opposing: [...opposing] } });
            s.fight.hands.player[0].state.sigils.push('broodParasite');
            await s.act('player', { type: 'play', card: 0, lane: 0 });
            expect(s.printAt('opposing', 0)).toBe(after);
        }
    });
});

sigil('droneHive', () => {
    it('gives an Insectodrone when struck or shot', async () => {
        const s = withSigil('droneHive', { field: { player: ['moleMan'], opposing: ['stoat'] } });
        await strike(s, ['opposing', 0], ['player', 0]);
        await shoot(s, ['opposing', 0], ['player', 0], 1);
        expect(s.hand('player')).toEqual(['insectodrone', 'insectodrone']);
    });
});

for (const [id, left] of [['spinewalker', 'vertebrae'], ['leapLeaver', 'leapingBot']] as const) {
    sigil(id, () => {
        it('moves and leaves a card behind', async () => {
            const s = withSigil(id, { field: { player: ['stoat'] } });
            await ringBell(s);
            expect(lanes(s, 'player')).toEqual([left, 'stoat', null, null]);
        });
    });
}

sigil('rooted', () => {
    it('can\'t move, be pushed or trade places', async () => {
        const s = scenario({ field: { player: ['stoat', 'mole', null, 'wolf'] } });
        s.addSigils('player', 1, 'rooted', 'strafe');
        s.addSigils('player', 0, 'strafePush');
        s.addSigils('player', 3, 'rampager');
        await ringBell(s);
        await ringBell(s);
        await ringBell(s);
        expect(s.printAt('player', 1)).toBe('mole');
    });

    it('keeps a Burrower from blocking, without getting stuck', async () => {
        const s = scenario({ turn: 'opposing', field: { player: [null, 'mole'], opposing: ['stoat'] } });
        s.addSigils('player', 1, 'rooted');
        await ringBell(s);
        expect(s.fight.points.opposing).toBe(1);
    });
});

sigil('hopper', () => {
    it('moves to a chosen empty space on its side', async () => {
        const s = withSigil('hopper', { field: { player: ['stoat', 'mole'] } });
        await ringBell(s);
        expect(targets(s)).toEqual([['player', 2], ['player', 3]]);
        await pick(s, ['player', 3]);
        expect(lanes(s, 'player')).toEqual([null, 'mole', null, 'stoat']);
        expect(s.fight.turn.side).toBe('opposing');
    });
});

describe('strafes next to a Hopper', () => {
    const hop = async (field: (string | null)[], strafer: number, id: Sigil, backward: boolean, to: number) => {
        const s = scenario({ field: { player: field } });
        s.addSigils('player', strafer, id);
        s.at('player', strafer)!.state.backward = backward;
        s.addSigils('player', field.indexOf('mole'), 'hopper');
        await ringBell(s);
        await pick(s, ['player', to]);
        expect(checkInvariants(s.host)).toEqual([]);
        return s;
    };

    for (const id of ['strafe', 'strafePush'] as const) {
        it(`${id} moves into the space a Hopper left`, async () => {
            const left = await hop(['mole', 'stoat', null, null], 1, id, true, 2);
            expect(lanes(left, 'player')).toEqual(['stoat', null, 'mole', null]);
            expect(left.at('player', 0)!.state.backward).toBe(true);
            const right = await hop([null, 'wolf', 'stoat', 'mole'], 2, id, false, 0);
            expect(lanes(right, 'player')).toEqual(['mole', 'wolf', null, 'stoat']);
        });
    }

    it('turns around when a Hopper lands in the way', async () => {
        const s = await hop(['mole', 'stoat', null, null], 1, 'strafe', false, 2);
        expect(lanes(s, 'player')).toEqual(['stoat', null, 'mole', null]);
    });

    it('leaves its card behind', async () => {
        const s = await hop(['mole', 'stoat', null, null], 1, 'spinewalker', true, 3);
        expect(lanes(s, 'player')).toEqual(['stoat', 'vertebrae', null, 'mole']);
    });

    it('moves two left-moving strafes side by side', async () => {
        const s = scenario({ field: { player: [null, 'stoat', 'wolf', null] } });
        for (const lane of [1, 2]) {
            s.addSigils('player', lane, 'strafe');
            s.at('player', lane)!.state.backward = true;
        }
        await ringBell(s);
        expect(lanes(s, 'player')).toEqual(['stoat', 'wolf', null, null]);
    });

    it('still moves and leaves its card after being pushed', async () => {
        const s = scenario({ field: { player: ['wolf', 'stoat', null, null] } });
        s.addSigils('player', 0, 'strafePush');
        s.addSigils('player', 1, 'spinewalker');
        await ringBell(s);
        expect(lanes(s, 'player')).toEqual([null, 'wolf', 'vertebrae', 'stoat']);
    });
});

sigil('rampager', () => {
    it('trades places, then turns around at the edge', async () => {
        const s = scenario({ field: { player: [null, null, 'stoat', 'mole'] } });
        s.addSigils('player', 2, 'rampager');
        await ringBell(s);
        expect(lanes(s, 'player')).toEqual([null, null, 'mole', 'stoat']);
        await ringBell(s);
        await ringBell(s);
        expect(lanes(s, 'player')).toEqual([null, null, 'stoat', 'mole']);
        expect(checkInvariants(s.host)).toEqual([]);
    });

    it('sets off Sentry for both cards that moved', async () => {
        const s = scenario({ field: { player: ['stoat', 'mole'], opposing: ['sentryBot', 'sentryBot'] } });
        s.addSigils('player', 0, 'rampager');
        await s.run({ type: 'move', from: ['player', 0], to: ['player', 1], swap: true });
        expect([0, 1].map(lane => s.at('player', lane)!.state.health)).toEqual([3, 1]);
    });
});

sigil('clinger', () => {
    it('moves next to a card that is played', async () => {
        const s = withSigil('clinger', { field: { player: ['stoat'] }, hands: { player: ['squirrel', 'squirrel'] } });
        await s.act('player', { type: 'play', card: 0, lane: 3 });
        expect(lanes(s, 'player')).toEqual([null, null, 'stoat', 'squirrel']);
        await s.act('player', { type: 'play', card: 0, lane: 1 });
        expect(lanes(s, 'player')).toEqual([null, 'squirrel', 'stoat', 'squirrel']);
    });
});

sigil('surveillance', () => {
    const withEye = () => {
        const s = scenario({ field: { player: ['stoat'] }, hands: { opposing: ['wolf', 'adder'], player: ['mole'] }, decks: { opposing: { main: ['elk', 'grizzly'] } } });
        s.addSigils('player', 0, 'surveillance');
        return s;
    };
    const seenHand = (s: Scenario, side: FightSide, hideOwn = false) => (translateFight(clone(s.fight), side, undefined, hideOwn).hands as Partial<Record<FightSide, { print: string }[]>>).opposing?.map(card => card.print);

    it('shows the opponent\'s hand to its owner only', async () => {
        const s = withEye();
        await s.run();
        expect(seenHand(s, 'player')).toEqual(['wolf', 'adder']);
        expect(seenHand(s, 'opposing')).toBeUndefined();
        expect(seenHand(s, 'player', true)).toBeUndefined();
        const [reveal] = s.eventsOfType('reveal');
        const seenBy = (side: FightSide, hideBoth = false) => translatePacket({ settled: [reveal] }, side, true, hideBoth).settled[0];
        expect(seenBy('player')).toMatchObject({ side: 'opposing', shown: true, cards: [{ print: 'wolf' }, { print: 'adder' }] });
        expect(JSON.stringify(seenBy('player'))).not.toContain('uid');
        expect(seenBy('opposing')).toEqual({ type: 'reveal', side: 'player', shown: true });
        expect(seenBy('player', true)).toEqual({ type: 'reveal', side: 'opposing', shown: true });
    });

    it('keeps the seen hand right through draws and plays, and hides it again after', async () => {
        const s = withEye();
        await s.run();
        const view = translateFight(clone(s.fight), 'player') as Fight<FightSide>;
        const follow = (settled: Event[]) => {
            for (const event of translatePacket({ settled }, 'player').settled) settleEvent(view, event);
            return view.hands.opposing?.map(card => card.print);
        };
        expect(follow(await s.run({ type: 'draw', side: 'opposing', source: 'main' }))).toEqual(['wolf', 'adder', 'grizzly']);
        const card = s.fight.hands.opposing[1];
        expect(follow(await s.run({ type: 'play', pos: ['opposing', 2], card, fromHand: ['opposing', 1] }))).toEqual(['wolf', 'grizzly']);
        expect(view.watched).toEqual({ player: false, opposing: true });
        expect(follow(await kill(s, 'player', 0))).toBeUndefined();
        const [draw] = translatePacket({ settled: await s.run({ type: 'draw', side: 'opposing', source: 'main' }) }, 'player').settled;
        expect(draw).toEqual({ type: 'draw', side: 'opposing' });
        expect(s.hand('opposing')).toEqual(['wolf', 'grizzly', 'elk']);
    });
});

sigil('haunter', () => {
    const haunted = (s: Scenario) => s.fight.haunted!.player;
    const withHaunter = async (opts: ScenarioOpts = {}) => {
        const s = scenario({ field: { player: ['stoat', null, 'mole'] }, hands: { player: ['squirrel'] }, ...opts });
        s.addSigils('player', 0, 'haunter', 'airborne', 'stinky');
        await kill(s, 'player', 0);
        return s;
    };

    it('leaves its other sigils for the next card played there', async () => {
        const s = await withHaunter();
        expect(haunted(s)).toEqual([['airborne', 'stinky'], null, null, null]);
        await s.act('player', { type: 'play', card: 0, lane: 0 });
        expect(sigilsAt(s, 'player', 0)).toEqual(['airborne', 'stinky']);
        expect(haunted(s)).toEqual([null, null, null, null]);
    });

    it('gives them to a card that moves there', async () => {
        const s = await withHaunter();
        await s.run({ type: 'move', from: ['player', 2], to: ['player', 0] });
        expect(sigilsAt(s, 'player', 0)).toContain('airborne');
        expect(haunted(s)).toEqual([null, null, null, null]);
    });

    it('does not haunt without another sigil', async () => {
        const s = withSigil('haunter', { field: { player: ['stoat'] } });
        await kill(s, 'player', 0);
        expect(haunted(s)[0]).toBeNull();
    });

    it('is on the right side for both players', async () => {
        const s = await withHaunter();
        const [event] = s.eventsOfType('haunt');
        expect(translatePacket({ settled: [event] }, 'opposing').settled[0]).toMatchObject({ pos: ['opposing', 0] });
        expect(translateFight(s.fight, 'opposing').haunted!.opposing[0]).toEqual(['airborne', 'stinky']);
    });
});

sigil('activatedTrade', () => {
    const deal = (opts: ScenarioOpts = {}) => {
        const s = scenario({
            field: { player: ['stoat', 'moxB'] },
            hands: { player: ['moxG', 'wolf'] },
            decks: { player: { main: ['elk', 'moxB', 'grizzly', 'moxO'] } },
            ...opts,
        });
        s.addSigils('player', 0, 'activatedTrade');
        return s;
    };
    const activate = (s: Scenario) => s.act('player', { type: 'activate', lane: 0, sigil: 'activatedTrade' });

    it('trades a Mox in hand for a chosen one in the deck', async () => {
        const s = deal();
        await activate(s);
        expect(s.host.waitingFor?.req).toEqual({ type: 'trade', hand: [0], choices: [1, 3] });
        await expect(s.respond('player', { type: 'trade', card: 1, idx: 1 })).rejects.toThrow('cannot trade');
        await expect(s.respond('player', { type: 'trade', card: 0, idx: 2 })).rejects.toThrow('cannot trade');
        await s.respond('player', { type: 'trade', card: 0, idx: 3 });
        expect(s.hand('player')).toEqual(['wolf', 'moxO']);
        expect(s.host.decks.player.main.map(idx => s.fight.decks.player.main[idx]).sort()).toEqual(['elk', 'grizzly', 'moxB', 'moxG']);
        expect(checkInvariants(s.host)).toEqual([]);
    });

    it('lists the choices in the same order however the deck is shuffled', async () => {
        const s = deal();
        s.host.decks.player.main = [3, 0, 1, 2];
        await activate(s);
        expect(s.host.waitingFor?.req).toMatchObject({ choices: [1, 3] });
    });

    it('needs a blue gem and a Mox in hand', async () => {
        await expect(activate(deal({ field: { player: ['stoat', 'moxG'] } }))).rejects.toThrow('blue');
        await expect(activate(deal({ hands: { player: ['wolf'] } }))).rejects.toThrow('no Mox');
    });

    it('does nothing with no Mox left in the deck', async () => {
        const s = deal({ decks: { player: { main: ['elk'] } } });
        await activate(s);
        expect(s.host.waitingFor).toBeNull();
        expect(s.hand('player')).toEqual(['moxG', 'wolf']);
    });

    it('tells the opponent nothing about either card', async () => {
        const s = deal();
        const settled = [...await activate(s), ...await s.respond('player', { type: 'trade', card: 0, idx: 3 })];
        const seen = JSON.stringify(translatePacket({ settled }, 'opposing').settled);
        expect(seen).not.toContain('mox');
        expect(seen).toContain('"hand":[],"choices":[]');
    });
});

describe('what a choice is for', () => {
    it('names the sigil and its space, and counts the choices waiting', async () => {
        const s = scenario({ field: { player: ['squirrel', 'squirrel'], opposing: ['wolf'] } });
        s.addSigils('player', 0, 'stenchLatch', 'skyLatch');
        await kill(s, 'player', 0);
        expect(s.fight.waitingFor?.by).toEqual({ sigil: 'stenchLatch', pos: ['field', ['player', 0]], count: [1, 2] });
        expect(translateFight(s.fight, 'opposing').waitingFor?.by?.pos).toEqual(['field', ['opposing', 0]]);
        await pick(s, ['player', 1]);
        expect(s.fight.waitingFor?.by).toEqual({ sigil: 'skyLatch', pos: ['field', ['player', 0]], count: [2, 2] });
    });

    it('has a prompt for every sigil that asks', () => {
        const asking = (Object.keys(sigils) as Sigil[]).filter(id => sigils[id].requests && id !== 'hoarder');
        expect(asking.filter(id => !sigils[id].prompt)).toEqual([]);
    });
});

describe('cards that wait for their art', () => {
    it('Spirit Orb leaves its gem for the next card', async () => {
        const s = scenario({ field: { player: ['spiritOrb'] }, hands: { player: ['squirrel'] } });
        await kill(s, 'player', 0);
        await s.act('player', { type: 'play', card: 0, lane: 0 });
        expect(sigilsAt(s, 'player', 0)).toEqual(['gainGemBlue']);
    });

    it('Shady Merchant can use the gem of a Sapphire Mox', async () => {
        const s = scenario({ field: { player: ['shadyMerchant', 'moxB'] }, hands: { player: ['moxG'] }, decks: { player: { main: ['moxO'] } } });
        await s.act('player', { type: 'activate', lane: 0, sigil: 'activatedTrade' });
        await s.respond('player', { type: 'trade', card: 0, idx: 0 });
        expect(s.hand('player')).toEqual(['moxO']);
    });
});

describe('sigils with limits', () => {
    it('Enlarge stops at 5', async () => {
        const s = scenario({ field: { player: ['boneHeap'] }, bones: { player: 20 } });
        const use = () => s.act('player', { type: 'activate', lane: 0, sigil: 'activatedStatsUp' });
        while (s.at('player', 0)!.state.power !== 5) await use();
        await expect(use()).rejects.toThrow('grow');
    });

    it('Bonehorn works 6 times a turn', async () => {
        const s = scenario({ field: { player: ['bonelordHorn'] } });
        const use = () => s.act('player', { type: 'activate', lane: 0, sigil: 'activatedEnergyToBones' });
        for (let i = 0; i < 6; i++) {
            s.fight.players.player.energy = [6, 6];
            await use();
        }
        await expect(use()).rejects.toThrow('6 times');
        await ringBell(s);
        await ringBell(s);
        await use();
        expect(s.fight.players.player.bones).toBe(14);
    });
});

describe('hidden traits', () => {
    it('are given their params', () => {
        for (const { prints, traitParams } of Object.values(rulesets))
            for (const trait of Object.values(prints).flatMap(print => print.traits ?? [])) {
                expect(traits).toHaveProperty(trait);
                expect(traitParams).toHaveProperty(trait);
            }
    });

    it('Ouroboros only gains power', async () => {
        const s = scenario({ field: { player: ['ouroboros'] } });
        await s.act('player', { type: 'hammer', lane: 0 });
        expect(s.fight.hands.player[0].state).toMatchObject({ power: 2, health: 1 });
    });

    it('Cat becomes an Undead Cat on its 9th sacrifice', async () => {
        const s = scenario({ field: { player: ['cat'] } });
        for (let i = 1; i <= 9; i++) {
            expect(s.printAt('player', 0)).toBe('cat');
            await s.run({ type: 'perish', pos: ['player', 0], cause: 'sac' });
        }
        expect(s.at('player', 0)).toMatchObject({ print: 'catUndead', state: { power: 3, health: 6 } });
    });
});

describe('ruleset', () => {
    const problems = (main: string[]) => getDeckProblems('rescrypted', { main, side: [] }).map(({ type }) => type);
    const base = [...Array(17).fill('squirrel')];

    it('allows 3 copies of a common and any number of an abundant card', () => {
        expect(problems([...base, 'stoat', 'stoat', 'stoat'])).toEqual([]);
        expect(problems([...base, 'stoat', 'stoat', 'stoat', 'stoat'])).toEqual(['copies']);
    });

    it('allows 2 temples', () => {
        expect(problems([...base, 'skeleton', 'skeleton', 'skeleton'])).toEqual([]);
        expect(problems([...base, 'skeleton', 'automaton', 'stoat'])).toEqual(['temples']);
    });

    it('gives every card that can be in a deck a temple', () => {
        const without = Object.entries(RULESET.prints).filter(([, print]) => !print.banned && !print.scrybe).map(([id]) => id);
        expect(without).toEqual([]);
    });

    it('has no Starvation, and neither player draws on their first turn', async () => {
        const settings = getDefaultSettings('rescrypted');
        expect(settings).toMatchObject({ starvation: false, secondPlayerDraws: false });
        expect(describeChanges(settings, 'rescrypted')).toEqual([]);

        const deck: DeckCards = { main: Array(20).fill('squirrel'), side: [] };
        const host = createFightHost(createFight(defaultFightOptions('rescrypted'), FIGHT_SIDES, { player: deck, opposing: deck }), 'seed');
        const s = scenario();
        s.host = host;
        s.tick = createTick(host, { adapter: shuffleDecks });
        await startGame(s.tick);
        const [first, second] = FIGHT_SIDES.map(side => host.fight.hands[side].length);
        expect(first).toBe(second);
        await ringBell(s);
        expect(host.fight.turn).toEqual({ side: 'opposing', phase: 'play' });
        expect(host.fight.hands.opposing).toHaveLength(second);
        await ringBell(s);
        expect(host.fight.turn.side).toBe('player');
        expect(host.fight.hands.player.length + +(host.fight.turn.phase === 'draw')).toBe(first + 1);
    });
});

it('picks up a game saved while a Sniper was aiming', async () => {
    const s = scenario({ field: { player: ['stoat'], opposing: [null, null, 'mole'] } });
    s.addSigils('player', 0, 'sniper');
    await ringBell(s);
    const old = clone(s.host);
    old.waitingFor = { side: 'player', sigil: 'sniper', event: old.waitingFor!.event, req: { type: 'snipe' } } as never;
    old.fight.waitingFor = { side: 'player', req: { type: 'snipe' } } as never;
    s.host = upgradeHost(old);
    s.tick = createTick(s.host, { adapter: shuffleDecks });
    await pick(s, ['opposing', 2]);
    expect(s.at('opposing', 2)!.state.health).toBe(3);
});

describe('random games', () => {
    it('stay in one piece with these sigils on every other card', async () => {
        const ids = Object.keys(rescryptedSigils) as Sigil[];
        const cards = Object.values(RULESET.prints).filter(print => !print.banned) as { sigils?: Sigil[] }[];
        const before = cards.map(card => card.sigils);
        cards.forEach((card, i) => {
            if (i % 2) card.sigils = [...card.sigils ?? [], ids[i % ids.length], ids[(i * 7 + 3) % ids.length]].filter((id, i, all) => all.indexOf(id) === i);
        });
        try {
            const failures: string[] = [];
            for (let i = 0; i < Number(process.env.RANDOM_GAMES ?? 300); i++) {
                const { seed, end, problems } = await playRandomGame(`rescrypted-${i}`, { ruleset: 'rescrypted' });
                if (problems.length || end === 'no-legal-move') failures.push(`${seed}: ${end} ${problems.join('; ')}`);
            }
            expect(failures).toEqual([]);
        } finally {
            cards.forEach((card, i) => { card.sigils = before[i]; });
        }
    }, 120_000);
});

sigil('radiotherapy', () => {
    const play = async (opts: ScenarioOpts) => {
        const s = scenario({ hands: { player: ['radbot'] }, energy: { player: 4 }, ...opts });
        await s.act('player', { type: 'play', card: 0, lane: 1 });
        return s;
    };
    const healths = (s: Scenario, side: FightSide) => s.fight.field[side].map(card => card?.state.health ?? null);

    it('takes 1 health from adjacent and opposing cards, and gives it back when it leaves', async () => {
        const s = await play({ field: { player: ['stoat', null, 'grizzly', 'stoat'], opposing: ['wolf', 'wolf', 'wolf'] } });
        expect(healths(s, 'player')).toEqual([1, 2, 4, 2]);
        expect(healths(s, 'opposing')).toEqual([2, 1, 2, null]);
        await s.act('player', { type: 'hammer', lane: 1 });
        expect(healths(s, 'player')).toEqual([2, null, 5, 2]);
        expect(healths(s, 'opposing')).toEqual([2, 2, 2, null]);
    });

    it('makes cards with 1 health perish, and doesn\'t bring them back', async () => {
        const s = await play({ field: { player: ['squirrel'], opposing: [null, 'squirrel'] } });
        expect(lanes(s, 'player')).toEqual([null, 'radbot', null, null]);
        expect(lanes(s, 'opposing')).toEqual([null, null, null, null]);
        expect(s.fight.players.opposing.bones).toBe(1);
        await s.act('player', { type: 'hammer', lane: 1 });
        expect(lanes(s, 'opposing')).toEqual([null, null, null, null]);
    });

    it('keeps other damage, and follows cards that move', async () => {
        const s = await play({ field: { opposing: [null, 'grizzly'] } });
        await shoot(s, ['player', 1], ['opposing', 1], 2);
        expect(healths(s, 'opposing')).toEqual([null, 2, null, null]);
        await s.run({ type: 'move', from: ['opposing', 1], to: ['opposing', 3] });
        expect(healths(s, 'opposing')).toEqual([null, null, null, 3]);
    });

    it('stacks, and ends when a Purist strips it', async () => {
        const s = await play({ field: { player: [null, null, 'grizzly', 'radbot'] } });
        expect(healths(s, 'player')).toEqual([null, 2, 3, 2]);
        await s.run({ type: 'play', pos: ['opposing', 1], card: { print: 'coffeeMage', state: { power: 0, health: 2, sigils: ['purist'] } } });
        expect(healths(s, 'player')).toEqual([null, 2, 4, 2]);
        expect(healths(s, 'opposing')).toEqual([null, 2, null, null]);
    });

    it('gives the health back after the card evolved', async () => {
        const s = scenario({ field: { player: ['wolfCub', 'radbot'] } });
        s.at('player', 0)!.state.health = 2;
        await ringBell(s);
        await ringBell(s);
        expect(lanes(s, 'player')).toEqual(['wolf', 'radbot', null, null]);
        const { health, irradiated } = s.at('player', 0)!.state;
        expect(irradiated).toBe(1);
        const printed = RULESET.prints.wolf.health - RULESET.prints.wolfCub.health;
        expect(health).toBe(printed + 1);
        await s.act('player', { type: 'hammer', lane: 1 });
        expect(healths(s, 'player')).toEqual([health + 1, null, null, null]);
    });

    it('makes a card swapping its stats perish when its new health is only 1', async () => {
        const s = await play({ field: { opposing: [null, 'swapbot'] } });
        await shoot(s, ['player', 1], ['opposing', 1], 1);
        expect(s.at('opposing', 1)).toBeNull();
    });
});

describe('several activated sigils', () => {
    it('runs a sigil the card has twice only once', async () => {
        const s = scenario({ field: { player: ['boneHeap'] }, bones: { player: 3 } });
        s.addSigils('player', 0, 'activatedStatsUp');
        await s.act('player', { type: 'activate', lane: 0, sigil: 'activatedStatsUp' });
        expect(s.fight.players.player.bones).toBe(1);
        expect(stats(s, 'player', 0)).toEqual([1, 2]);
    });

    it('needs enough to pay for all of them', async () => {
        for (const [bones, usable] of [[2, false], [3, true]] as const) {
            const s = scenario({ field: { player: ['boneHeap'] }, bones: { player: bones } });
            s.addSigils('player', 0, 'activatedDrawSkeleton');
            expect(getLegalMoves(s.fight, 'player').some(move => move.type === 'action' && move.action.type === 'activate')).toBe(usable);
            const act = s.act('player', { type: 'activate', lane: 0, sigil: 'activatedStatsUp' });
            if (!usable) await expect(act).rejects.toThrow('pay for all');
            else await act;
            expect(s.fight.players.player.bones).toBe(usable ? 0 : 2);
        }
    });
});

sigil('pinch', () => {
    type Relocate = { cards: [FightSide, number][], spaces: [FightSide, number][] };
    const req = (s: Scenario) => s.fight.waitingFor!.req as unknown as Relocate;
    const index = (list: [FightSide, number][], side: FightSide, lane: number) => list.findIndex(pos => pos[0] === side && pos[1] === lane);
    const move = (s: Scenario, side: FightSide, from: number, to: number, toSide = side) => (
        s.respond('player', { type: 'relocate', move: [index(req(s).cards, side, from), index(req(s).spaces, toSide, to)] })
    );
    const play = async () => {
        const s = scenario({ field: { player: ['moxG'], opposing: ['stoat', 'wolf', null, 'grizzly'] }, hands: { player: ['mageHand'] } });
        return s;
    };
    const begin = (s: Scenario) => s.act('player', { type: 'play', card: 0, lane: 3 });

    it('moves each card once in any order, and a card that was swapped away can still move', async () => {
        const s = await play();
        await begin(s);
        expect(req(s).cards).toHaveLength(5);
        await move(s, 'opposing', 3, 0);
        expect(lanes(s, 'opposing')).toEqual(['grizzly', 'wolf', null, 'stoat']);
        expect(index(req(s).cards, 'opposing', 0)).toBe(-1);
        await move(s, 'player', 3, 0);
        expect(lanes(s, 'player')).toEqual(['mageHand', null, null, 'moxG']);
        await move(s, 'opposing', 3, 2);
        await move(s, 'player', 3, 1);
        await move(s, 'opposing', 1, 3);
        expect(lanes(s, 'opposing')).toEqual(['grizzly', null, 'stoat', 'wolf']);
        expect(lanes(s, 'player')).toEqual(['mageHand', 'moxG', null, null]);
        expect(s.fight.waitingFor).toBeNull();
        expect(checkInvariants(s.host)).toEqual([]);
    });

    it('refuses to cross over or move a Rooted card', async () => {
        const s = await play();
        s.addSigils('opposing', 1, 'rooted');
        await begin(s);
        expect(index(req(s).cards, 'opposing', 1)).toBe(-1);
        expect(index(req(s).spaces, 'opposing', 1)).toBe(-1);
        await expect(move(s, 'opposing', 0, 1, 'player')).rejects.toThrow('cannot move');
    });

    it('skips a card with nowhere to go', async () => {
        const s = scenario({ field: { player: ['moxG'], opposing: ['stoat', 'wolf', 'wolf', 'wolf'] }, hands: { player: ['mageHand'] } });
        s.addSigils('player', 0, 'rooted');
        for (const lane of [1, 2, 3]) s.addSigils('opposing', lane, 'rooted');
        await begin(s);
        expect(req(s).cards).toEqual([['player', 3]]);
        await move(s, 'player', 3, 1);
        expect(s.fight.waitingFor).toBeNull();
    });

    it('cancels the moves left when Mage Hand dies', async () => {
        const s = await play();
        s.addSigils('opposing', 1, 'sentry');
        await begin(s);
        s.at('player', 3)!.state.health = 1;
        await move(s, 'player', 3, 1);
        expect(lanes(s, 'player')).toEqual(['moxG', null, null, null]);
        expect(s.fight.waitingFor).toBeNull();
        expect(checkInvariants(s.host)).toEqual([]);
    });
});

sigil('purist', () => {
    it.each(['waterborne', 'waterborneTentacle'] as const)('drowns a submerged card with %s', async sigil => {
        const s = scenario({ field: { player: [null, 'moxB'], opposing: ['riverOtter'] }, hands: { player: ['coffeeMage'] } });
        Object.assign(s.at('opposing', 0)!.state, { flipped: true, sigils: [sigil] });
        const { bones } = s.fight.players.opposing;
        await s.act('player', { type: 'play', card: 0, lane: 0 });
        expect(lanes(s, 'opposing')).toEqual([null, null, null, null]);
        expect(lanes(s, 'player')).toEqual(['coffeeMage', 'moxB', null, null]);
        expect(s.fight.players.opposing.bones).toBe(bones + 1);
    });

    it('drowns a submerged card only after all its sigils are gone', async () => {
        const s = scenario({ field: { player: [null, 'moxB'], opposing: ['riverOtter'] }, hands: { player: ['coffeeMage'] } });
        s.at('opposing', 0)!.state.flipped = true;
        s.addSigils('opposing', 0, 'unkillable', 'detonator');
        await s.act('player', { type: 'play', card: 0, lane: 0 });
        expect(lanes(s, 'opposing')).toEqual([null, null, null, null]);
        expect(lanes(s, 'player')).toEqual(['coffeeMage', 'moxB', null, null]);
        expect(s.hand('opposing')).toEqual([]);
    });

    it('does not drown a Waterborne card that is face up', async () => {
        const s = scenario({ field: { player: ['coffeeMage'] }, hands: { opposing: [] }, turn: 'opposing' });
        await s.run({ type: 'play', pos: ['opposing', 0], card: { print: 'riverOtter', state: { power: 1, health: 1, sigils: ['waterborne'] } } });
        await ringBell(s);
        expect(lanes(s, 'opposing')).toEqual(['riverOtter', null, null, null]);
        expect(s.at('opposing', 0)!.state.flipped).toBeFalsy();
    });

    it('does not drown a submerged card that loses another sigil or still has a Waterborne', async () => {
        const s = scenario({ field: { opposing: ['riverOtter'] } });
        s.at('opposing', 0)!.state.flipped = true;
        s.addSigils('opposing', 0, 'airborne', 'waterborne');
        await s.run({ type: 'loseSigil', pos: ['opposing', 0], sigil: 'airborne' });
        await s.run({ type: 'loseSigil', pos: ['opposing', 0], sigil: 'waterborne' });
        expect(lanes(s, 'opposing')).toEqual(['riverOtter', null, null, null]);
        await s.run({ type: 'loseSigil', pos: ['opposing', 0], sigil: 'waterborne' });
        expect(lanes(s, 'opposing')).toEqual([null, null, null, null]);
    });

    it('strips the card it is played opposite, even after the Purist is gone', async () => {
        const s = scenario({ field: { player: [null, 'moxB'], opposing: ['adder'] }, hands: { player: ['coffeeMage'] } });
        await s.act('player', { type: 'play', card: 0, lane: 0 });
        expect(sigilsAt(s, 'opposing', 0)).toEqual([]);
        await kill(s, 'player', 0);
        expect(sigilsAt(s, 'opposing', 0)).toEqual([]);
    });

    it('strips cards that are played or move opposite it, and leaves the rest alone', async () => {
        const s = scenario({ field: { player: ['coffeeMage'], opposing: [null, 'elk', 'adder'] }, hands: { opposing: ['squirrel'] }, turn: 'opposing' });
        await s.run({ type: 'move', from: ['opposing', 1], to: ['opposing', 0] });
        expect(sigilsAt(s, 'opposing', 0)).toEqual([]);
        expect(sigilsAt(s, 'opposing', 2)).toEqual(['deathTouch']);
        await kill(s, 'opposing', 0);
        await s.run({ type: 'move', from: ['opposing', 2], to: ['opposing', 0] });
        expect(sigilsAt(s, 'opposing', 0)).toEqual([]);
    });

    it('strips a sigil that a card gains while opposing it', async () => {
        const s = scenario({ field: { player: ['coffeeMage'], opposing: ['wolf'] } });
        await s.run({ type: 'newSigil', pos: ['field', ['opposing', 0]], sigil: 'airborne' });
        expect(sigilsAt(s, 'opposing', 0)).toEqual([]);
    });

    it.each(['steelMice', 'warren', 'theDaus', 'shieldlock', 'keeper', 'mageHand', 'boundWizard'])('runs before anything %s does when played', async print => {
        const play = async (lane: number) => {
            const s = scenario({
                field: { player: ['coffeeMage', null, 'grizzly'], opposing: [null, null, null, 'moxB'] },
                hands: { opposing: [print] },
                decks: { opposing: { main: ['stoat', 'adder'] } },
                turn: 'opposing',
            });
            await s.run({ type: 'play', card: s.fight.hands.opposing[0], pos: ['opposing', lane], fromHand: ['opposing', 0] });
            return s;
        };
        const faced = await play(0);
        expect(new Set(faced.events.map(event => event.type))).toEqual(new Set(['play', 'loseSigil']));
        expect(sigilsAt(faced, 'opposing', 0)).toEqual([]);
        expect(faced.host.waitingFor).toBeFalsy();
        const free = await play(1);
        expect(free.events.length).toBeGreaterThan(1);
    });

    it('runs before a card that reacts to the Purist itself', async () => {
        const s = scenario({ field: { opposing: ['bullFought'] }, hands: { player: ['coffeeMage'] } });
        await s.run({ type: 'play', card: s.fight.hands.player[0], pos: ['player', 0], fromHand: ['player', 0] });
        expect(stats(s, 'opposing', 0)).toEqual([1, 1]);
        expect(sigilsAt(s, 'opposing', 0)).toEqual([]);
    });

    it('strips both cards when two Purists meet', async () => {
        const s = scenario({ field: { opposing: ['coffeeMage'] }, hands: { player: ['coffeeMage'] } });
        await s.run({ type: 'play', card: s.fight.hands.player[0], pos: ['player', 0], fromHand: ['player', 0] });
        expect(sigilsAt(s, 'player', 0)).toEqual([]);
        expect(sigilsAt(s, 'opposing', 0)).toEqual([]);
    });
});

sigil('plotArmor', () => {
    it.each([0, 1])('negates only the lethal hit after losing %i lives', async deaths => {
        const s = scenario({ field: { player: ['grizzly', 'stoat', 'wolf'], opposing: [null, null, null, 'bookShield'] } });
        s.fight.players.opposing.deaths = deaths;
        await ringBell(s);
        expect(s.fight.points.player).toBe(4);
        expect(s.fight.players.opposing.deaths).toBe(deaths);
    });

    it('negates Airborne strikes over a card, but not strikes on a card', async () => {
        const s = scenario({ field: { player: ['wolf', 'wolf'], opposing: ['grizzly', 'grizzly', null, 'bookShield'] } });
        s.addSigils('player', 0, 'airborne');
        s.fight.points.player = 4;
        await ringBell(s);
        expect(s.fight.points.player).toBe(4);
        expect(s.at('opposing', 1)!.state.health).toBe(2);
    });

    it('still lets a Burrower block', async () => {
        const s = scenario({ field: { player: ['wolf'], opposing: [null, 'mole', null, 'bookShield'] } });
        s.fight.points.player = 4;
        await ringBell(s);
        expect(s.printAt('opposing', 0)).toBe('mole');
        expect(s.at('opposing', 0)!.state.health).toBe(1);
    });

    it('doesn\'t protect the opponent', async () => {
        const s = scenario({ field: { player: ['grizzly', 'wolf', null, 'bookShield'] } });
        await ringBell(s);
        expect(s.fight.players.opposing.deaths).toBe(1);
    });
});

sigil('gemSkeptic', () => {
    it('stops its owner from playing any gem card, Spirit Orb and Mox Mage included', async () => {
        const hand = ['moxG', 'spiritOrb', 'moxMage', 'squirrel'];
        const s = scenario({ field: { player: ['gemModule'] }, hands: { player: hand, opposing: ['moxG'] }, bones: { player: 5 } });
        const played = getLegalMoves(s.fight, 'player').flatMap(move => move.type === 'action' && move.action.type === 'play' ? [move.action.card] : []);
        expect([...new Set(played)]).toEqual([3]);
        for (const card of [0, 1, 2]) await expect(s.act('player', { type: 'play', card, lane: 1 })).rejects.toThrow('Gem Skeptic');
        s.fight.turn.side = 'opposing';
        await s.act('opposing', { type: 'play', card: 0, lane: 1 });
        expect(s.printAt('opposing', 1)).toBe('moxG');
    });
});

sigil('gemGuardian', () => {
    it('negates strikes on gem cards only', async () => {
        const s = scenario({ field: { player: ['stoat', 'stoat', 'stoat'], opposing: ['moxG', 'spiritOrb', 'guardianMage'] } });
        await ringBell(s);
        expect(lanes(s, 'opposing')).toEqual(['moxG', 'spiritOrb', null, null]);
    });

    it('lets an Airborne card fly over a gem card', async () => {
        const s = scenario({ field: { player: ['hawk'], opposing: ['moxG', 'guardianMage'] } });
        await ringBell(s);
        expect(s.fight.points.player).toBe(3);
    });
});

sigil('gemscavator', () => {
    it('trades places with a gem card and takes the strike', async () => {
        const s = scenario({ field: { player: ['stoat'], opposing: ['moxMage', null, 'whackAMage'] } });
        await ringBell(s);
        expect(lanes(s, 'opposing')).toEqual(['whackAMage', null, 'moxMage', null]);
        expect(s.at('opposing', 0)!.state.health).toBe(2);
    });

    it('takes one strike when there are two of them, and spares an Armored gem\'s shield', async () => {
        const s = scenario({ field: { player: ['stoat'], opposing: ['moxG', 'whackAMage', 'whackAMage'] } });
        s.addSigils('opposing', 0, 'armored');
        await ringBell(s);
        expect(lanes(s, 'opposing')).toEqual(['whackAMage', 'moxG', 'whackAMage', null]);
        expect(sigilsAt(s, 'opposing', 1)).toContain('armored');
        expect(s.at('opposing', 0)!.state.health + s.at('opposing', 2)!.state.health).toBe(5);
    });

    it('stays put when it is Rooted', async () => {
        const s = scenario({ field: { player: ['stoat'], opposing: ['moxG', 'whackAMage'] } });
        s.addSigils('opposing', 1, 'rooted');
        await ringBell(s);
        expect(lanes(s, 'opposing')).toEqual([null, 'whackAMage', null, null]);
    });
});

sigil('ruinEater', () => {
    it('replaces a gem card that perishes by combat with a Mycelimage', async () => {
        const s = scenario({ field: { player: ['stoat'], opposing: ['moxG', 'mycelimage'] } });
        await ringBell(s);
        expect(lanes(s, 'opposing')).toEqual(['mycelimage', 'mycelimage', null, null]);
    });

    it('ignores the hammer, other cards and the other side', async () => {
        const s = scenario({ field: { player: ['mycelimage', 'moxG', 'stoat'], opposing: ['moxG'] } });
        await s.act('player', { type: 'hammer', lane: 1 });
        await kill(s, 'player', 2);
        await kill(s, 'opposing', 0);
        expect(lanes(s, 'player')).toEqual(['mycelimage', null, null, null]);
        expect(lanes(s, 'opposing')).toEqual([null, null, null, null]);
    });
});

sigil('rockCandy', () => {
    it('lets gem cards be sacrificed for blood equal to their gems', async () => {
        const s = scenario({ field: { player: ['confectioner', 'moxGO'] }, hands: { player: ['adder'] } });
        await s.act('player', { type: 'play', card: 0, lane: 1, sacs: [1] });
        await s.act('player', { type: 'play', card: 0, lane: 1 });
        expect(lanes(s, 'player')).toEqual(['confectioner', 'adder', null, null]);
    });

    it('needs the Confectioner on the board', async () => {
        const s = scenario({ field: { player: ['moxGO'] }, hands: { player: ['adder'] } });
        await expect(s.act('player', { type: 'play', card: 0, lane: 0, sacs: [0] })).rejects.toThrow();
    });

    it('doesn\'t help with cards that can\'t be sacrificed and give no gem', async () => {
        const s = scenario({ field: { player: ['confectioner', 'leapingBot'] }, hands: { player: ['stoat'] } });
        await expect(s.act('player', { type: 'play', card: 0, lane: 1, sacs: [1] })).rejects.toThrow();
    });
});

describe('Child 13', () => {
    const sacrifice = (s: Scenario) => s.run({ type: 'perish', pos: ['player', 0], cause: 'sac' });

    it('wakes up and falls asleep with each sacrifice, keeping what it gained and lost', async () => {
        const s = scenario({ field: { player: ['child13'] } });
        await s.run({ type: 'stats', pos: ['player', 0], health: 4, power: 1 });
        await s.run({ type: 'newSigil', pos: ['field', ['player', 0]], sigil: 'sharp' });
        const { uid } = s.at('player', 0)!;
        s.events = [];
        await sacrifice(s);
        expect(s.events.map(event => event.type)).toEqual(['altPortrait', 'stats', 'newSigil']);
        expect(s.printAt('player', 0)).toBe('child13');
        expect(s.at('player', 0)!.state.altPortrait).toBe(true);
        expect(s.at('player', 0)!.uid).toBe(uid);
        expect(stats(s, 'player', 0)).toEqual([3, 4]);
        expect(sigilsAt(s, 'player', 0)).toEqual(['manyLives', 'sharp', 'airborne']);
        await sacrifice(s);
        expect(s.printAt('player', 0)).toBe('child13');
        expect(s.at('player', 0)!.state.altPortrait).toBe(false);
        expect(stats(s, 'player', 0)).toEqual([1, 4]);
        expect(sigilsAt(s, 'player', 0)).toEqual(['manyLives', 'sharp']);
    });

    it('falls asleep when it is copied', async () => {
        const s = scenario({ field: { player: ['child13'] } });
        await s.run({ type: 'newSigil', pos: ['field', ['player', 0]], sigil: 'unkillable' });
        await sacrifice(s);
        await kill(s, 'player', 0);
        const { print, state } = s.fight.hands.player.at(-1)!;
        expect(print).toBe('child13');
        expect(state.altPortrait).toBeFalsy();
        expect(state).toMatchObject({ power: 0, health: 1, sigils: ['manyLives'] });
    });

    it('is only boosted by Invigorator while asleep', async () => {
        const s = scenario({ field: { player: ['child13', 'stoat'] } });
        await s.run({ type: 'newSigil', pos: ['field', ['player', 1]], sigil: 'invigorator' });
        expect(s.powerAt('player', 0)).toBe(1);
        await sacrifice(s);
        expect(s.powerAt('player', 0)).toBe(2);
    });
});

describe('cards returning to your hand', () => {
    const inHand = (s: Scenario) => s.fight.hands.player.map(({ print, state }) => [print, state.power, state.health, state.sigils]);

    it('Ouroboros loses the sigils it gained but keeps its growth', async () => {
        const s = scenario({ field: { player: ['ouroboros', 'paralatcher'] } });
        await kill(s, 'player', 1);
        await pick(s, ['player', 0]);
        expect(sigilsAt(s, 'player', 0)).toEqual(['unkillable', 'airborne']);
        await kill(s, 'player', 0);
        expect(inHand(s)).toEqual([['ouroboros', 2, 1, ['unkillable']]]);
        await s.run({ type: 'play', card: s.fight.hands.player[0], pos: ['player', 0], fromHand: ['player', 0] });
        await kill(s, 'player', 0);
        expect(inHand(s)).toEqual([['ouroboros', 3, 1, ['unkillable']]]);
    });

    it('Ouroboros does not return once Purist took its Unkillable, even after Coffee Mage is gone', async () => {
        const s = scenario({ field: { opposing: ['coffeeMage'] }, hands: { player: ['ouroboros'] } });
        await s.run({ type: 'play', card: s.fight.hands.player[0], pos: ['player', 0], fromHand: ['player', 0] });
        await kill(s, 'opposing', 0);
        await kill(s, 'player', 0);
        expect(inHand(s)).toEqual([]);
    });

    it('Steel Mice replayed by Double Death leave a plain copy without Fecundity', async () => {
        const s = scenario({ field: { player: ['steelMice', 'necromancer'] } });
        await s.run({ type: 'newSigil', pos: ['field', ['player', 0]], sigil: 'airborne' });
        await kill(s, 'player', 0);
        expect(inHand(s)).toEqual([['steelMice', 1, 1, []]]);
    });

    it('a card printed with two Fecundities leaves a copy with none', async () => {
        const s = anyScenario({ ruleset: 'vanilla', hands: { player: ['fieldMiceFused'] } });
        await s.run({ type: 'play', card: s.fight.hands.player[0], pos: ['player', 0], fromHand: ['player', 0] });
        expect(s.fight.hands.player.length).toBeGreaterThan(0);
        for (const { state } of s.fight.hands.player) expect(state.sigils).not.toContain('drawCopy');
    });
});

describe('Swapbot', () => {
    it('changes its portrait each time its stats switch', async () => {
        const s = scenario({ field: { player: ['swapbot'], opposing: ['stoat'] } });
        await s.run({ type: 'stats', pos: ['player', 0], power: 3 });
        s.events = [];
        await shoot(s, ['opposing', 0], ['player', 0], 1);
        expect(s.events.map(event => event.type)).toEqual(['shoot', 'altPortrait', 'swapStats']);
        expect(stats(s, 'player', 0)).toEqual([4, 3]);
        expect(s.at('player', 0)!.state.altPortrait).toBe(true);
        await shoot(s, ['opposing', 0], ['player', 0], 1);
        expect(stats(s, 'player', 0)).toEqual([2, 4]);
        expect(s.at('player', 0)!.state.altPortrait).toBe(false);
    });

    it('leaves other cards with Swapper alone', async () => {
        const s = scenario({ field: { player: ['riverSnapper'], opposing: ['stoat'] } });
        await s.run({ type: 'newSigil', pos: ['field', ['player', 0]], sigil: 'swapper' });
        await shoot(s, ['opposing', 0], ['player', 0], 1);
        expect(s.at('player', 0)!.state.altPortrait).toBeUndefined();
    });

    it('starts over when it is copied', async () => {
        const s = scenario({ field: { player: ['swapbot'], opposing: ['stoat'] } });
        await s.run({ type: 'newSigil', pos: ['field', ['player', 0]], sigil: 'unkillable' });
        await shoot(s, ['opposing', 0], ['player', 0], 1);
        await kill(s, 'player', 0);
        const { print, state } = s.fight.hands.player.at(-1)!;
        expect(print).toBe('swapbot');
        expect(state.altPortrait).toBeFalsy();
        expect(state).toMatchObject({ power: 1, health: 5 });
    });
});

describe('gem cards', () => {
    it('Spirit Orb and Mox Mage keep a Gem Dependant card alive', async () => {
        for (const gem of ['spiritOrb', 'moxMage']) {
            const s = scenario({ field: { player: ['mageKnight', gem] } });
            await ringBell(s);
            expect(s.printAt('player', 0)).toBe('mageKnight');
        }
    });
});

describe('coverage', () => {
    it('every Rescrypted sigil has a test', () => {
        expect(Object.keys(rescryptedSigils).filter(id => !tested.has(id))).toEqual([]);
    });
});
