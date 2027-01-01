import { describe, expect, it } from 'vitest';
import { Scenario, scenario } from './harness';
import { checkInvariants } from './invariants';
import { sigilInfos } from '@/lib/defs/sigils';
import { rescryptedSigils } from '@/lib/defs/sigils/rescrypted';

// One test per sigil, written from the sigil's description in lib/defs/sigils/.
// The description is quoted above each group, so a failing test points at a mismatch
// between what the card says and what the engine does.

/** Ends the turn of whoever is playing: attacks, end-of-turn effects, then the other side's turn starts. */
const ringBell = (s: Scenario) => s.act(s.fight.turn.side, { type: 'bellRing' });

/** Pays a blood cost by sacrificing `sacs`, then places the card. */
async function playWithSacs(s: Scenario, card: number, lane: number, sacs: number[]) {
    await s.act('player', { type: 'play', card, lane, sacs });
    await s.act('player', { type: 'play', card, lane });
}

const tested = new Set<string>();
const sigil = (id: keyof typeof sigilInfos & string, fn: () => void) => {
    tested.add(id);
    describe(`${sigilInfos[id].name} (${id}): "${sigilInfos[id].description}"`, fn);
};

sigil('airborne', () => {
    it('attacks the opponent directly over a blocker', async () => {
        const s = scenario({ field: { player: ['hawk'], opposing: ['grizzly'] } });
        await ringBell(s);
        expect(s.fight.points.player).toBe(3);
        expect(s.at('opposing', 0)!.state.health).toBe(6);
    });

    it('is not hurt by Sharp Quills on the card it flies over', async () => {
        const s = scenario({ field: { player: ['sparrow'], opposing: ['porcupine'] } });
        await ringBell(s);
        expect(s.at('player', 0)!.state.health).toBe(2);
    });

    it('does not trigger Bees Within on the card it flies over', async () => {
        const s = scenario({ field: { player: ['sparrow'], opposing: ['stoat'] } });
        s.addSigils('opposing', 0, 'beesWithin');
        await ringBell(s);
        expect(s.hand('opposing')).toEqual([]);
    });
});

sigil('mightyLeap', () => {
    it('blocks an Airborne attacker', async () => {
        const s = scenario({ field: { player: ['sparrow'], opposing: ['bullfrog'] } });
        await ringBell(s);
        expect(s.fight.points.player).toBe(0);
        expect(s.at('opposing', 0)!.state.health).toBe(2);
    });
});

sigil('antSpawner', () => {
    it('adds a Worker Ant to your hand when played', async () => {
        const s = scenario({ hands: { player: ['queenAnt'] }, field: { player: ['squirrel', 'squirrel'] } });
        await playWithSacs(s, 0, 2, [0, 1]);
        expect(s.hand('player')).toEqual(['workerAnt']);
    });
});

sigil('beesWithin', () => {
    it('adds a Bee to your hand when struck', async () => {
        const s = scenario({ turn: 'opposing', field: { player: ['beehive'], opposing: ['stoat'] } });
        await ringBell(s);
        expect(s.hand('player')).toEqual(['bee']);
    });

    it('adds a Bee to your hand when shot', async () => {
        const s = scenario({ field: { player: ['beehive'], opposing: ['stoat'] } });
        await s.run({ type: 'shoot', from: ['opposing', 0], to: ['player', 0], damage: 1 });
        expect(s.hand('player')).toEqual(['bee']);
    });
});

sigil('bellist', () => {
    it('creates a Chime on each adjacent empty space when played', async () => {
        const s = scenario({ hands: { player: ['theDaus'] }, field: { player: [null, null, 'squirrel', 'squirrel'] } });
        await playWithSacs(s, 0, 1, [2, 3]);
        expect(s.fight.field.player.map(c => c?.print ?? null)).toEqual(['chime', 'theDaus', 'chime', null]);
    });
});

sigil('damBuilder', () => {
    it('creates a Dam on each adjacent empty space when played', async () => {
        const s = scenario({ hands: { player: ['beaver'] }, field: { player: [null, null, null, 'squirrel'] } });
        await playWithSacs(s, 0, 1, [3]);
        expect(s.fight.field.player.map(c => c?.print ?? null)).toEqual(['dam', 'beaver', 'dam', null]);
    });

    it('skips adjacent spaces that are taken', async () => {
        const s = scenario({ hands: { player: ['beaver'] }, field: { player: ['stoat', null, null, 'squirrel'] } });
        await playWithSacs(s, 0, 1, [3]);
        expect(s.fight.field.player.map(c => c?.print ?? null)).toEqual(['stoat', 'beaver', 'dam', null]);
    });
});

sigil('bombSpewer', () => {
    it('fills every empty space on both sides with an Explode Bot', async () => {
        const s = scenario({ hands: { player: ['bombMaiden'] }, energy: { player: 3 }, field: { opposing: ['stoat'] } });
        await s.act('player', { type: 'play', card: 0, lane: 0 });
        expect(s.fight.field.player.map(c => c?.print)).toEqual(['bombMaiden', 'explodeBot', 'explodeBot', 'explodeBot']);
        expect(s.fight.field.opposing.map(c => c?.print)).toEqual(['stoat', 'explodeBot', 'explodeBot', 'explodeBot']);
    });
});

sigil('boneDigger', () => {
    it('gives its owner a bone at the end of their turn', async () => {
        const s = scenario({ field: { player: ['gravedigger'] } });
        await ringBell(s);
        expect(s.fight.players.player.bones).toBe(1);
    });

    it('does nothing at the end of the opponent\'s turn', async () => {
        const s = scenario({ field: { opposing: ['gravedigger'] } });
        await ringBell(s);
        expect(s.fight.players.opposing.bones).toBe(0);
    });
});

sigil('boneless', () => {
    it('awards no bones when it dies', async () => {
        const s = scenario({ field: { player: ['witheredCorpse'] } });
        await s.act('player', { type: 'hammer', lane: 0 });
        expect(s.fight.players.player.bones).toBe(0);
    });
});

sigil('brittle', () => {
    it('perishes after attacking', async () => {
        const s = scenario({ field: { player: ['skeleton'] } });
        await ringBell(s);
        expect(s.fight.points.player).toBe(1);
        expect(s.printAt('player', 0)).toBeNull();
    });
});

sigil('chaseAttack', () => {
    it('moves into an empty space that is about to be attacked', async () => {
        const s = scenario({ field: { player: ['stoat'], opposing: [null, null, 'mole'] } });
        await ringBell(s);
        expect(s.printAt('opposing', 0)).toBe('mole');
        expect(s.at('opposing', 0)!.state.health).toBe(3);
        expect(s.fight.points.player).toBe(0);
    });
});

sigil('chaseOpposingPlay', () => {
    it('moves opposite a card played across from an empty space', async () => {
        const s = scenario({ hands: { player: ['squirrel'] }, field: { opposing: ['bloodhound'] } });
        await s.act('player', { type: 'play', card: 0, lane: 2 });
        expect(s.printAt('opposing', 2)).toBe('bloodhound');
    });
});

sigil('corpseEater', () => {
    it('is played from hand onto the space of a card that died in combat', async () => {
        const s = scenario({ turn: 'opposing', hands: { player: ['corpseMaggots'] }, field: { player: ['squirrel'], opposing: ['wolf'] } });
        await ringBell(s);
        expect(s.printAt('player', 0)).toBe('corpseMaggots');
        expect(s.hand('player')).toEqual([]);
    });

    it('ignores a card that was hammered', async () => {
        const s = scenario({ hands: { player: ['corpseMaggots'] }, field: { player: ['squirrel'] } });
        await s.act('player', { type: 'hammer', lane: 0 });
        expect(s.printAt('player', 0)).toBeNull();
        expect(s.hand('player')).toEqual(['corpseMaggots']);
    });
});

sigil('deathTouch', () => {
    it('kills any card it damages', async () => {
        const s = scenario({ field: { player: ['adder'], opposing: ['grizzly'] } });
        await ringBell(s);
        expect(s.printAt('opposing', 0)).toBeNull();
    });
});

sigil('stone', () => {
    it('is immune to Death Touch', async () => {
        const s = scenario({ field: { player: ['adder'], opposing: ['practiceMage'] } });
        await ringBell(s);
        expect(s.printAt('opposing', 0)).toBe('practiceMage');
        expect(s.at('opposing', 0)!.state.health).toBe(2);
    });

    it('is immune to Stinky', () => {
        const s = scenario({ field: { player: ['skunk'], opposing: ['wolf'] } });
        s.addSigils('opposing', 0, 'stone');
        expect(s.powerAt('opposing', 0)).toBe(3);
    });
});

sigil('detonator', () => {
    it('deals 5 damage to adjacent and opposing cards when it dies', async () => {
        const s = scenario({ field: { player: ['riverSnapper', 'explodeBot', 'urayuli'], opposing: [null, 'urayuli'] } });
        await s.act('player', { type: 'hammer', lane: 1 });
        expect(s.at('player', 0)!.state.health).toBe(1);
        expect(s.at('player', 2)!.state.health).toBe(2);
        expect(s.at('opposing', 1)!.state.health).toBe(2);
    });
});

sigil('doubleAttack', () => {
    it('strikes the opposing space twice', async () => {
        const s = scenario({ field: { player: ['direWolf'] } });
        await ringBell(s);
        expect(s.fight.points.player).toBe(4);
    });
});

sigil('doubleDeath', () => {
    it('makes another card you own die twice', async () => {
        const s = scenario({ field: { player: ['necromancer', 'ratKing'] } });
        await s.act('player', { type: 'hammer', lane: 1 });
        expect(s.fight.players.player.bones).toBe(8);
    });
});

sigil('drawCopy', () => {
    it('adds a copy of itself to your hand when played', async () => {
        const s = scenario({ hands: { player: ['steelMice'] }, energy: { player: 4 } });
        await s.act('player', { type: 'play', card: 0, lane: 0 });
        expect(s.hand('player')).toEqual(['steelMice']);
    });
});

sigil('drawNewHand', () => {
    const playDeadHand = async (main: string[]) => {
        const s = scenario({
            ruleset: 'vanilla',
            hands: { player: ['stoat', 'deadHand', 'rabbit'], opposing: ['wolf'] },
            decks: { player: { main, side: ['squirrel'] } },
            bones: { player: 5 },
        });
        await s.act('player', { type: 'play', card: 1, lane: 0 });
        expect(s.printAt('player', 0)).toBe('deadHand');
        expect(s.hand('opposing')).toEqual(['wolf']);
        expect(checkInvariants(s.host)).toEqual([]);
        return s;
    };

    it('replaces your hand with 4 cards from your deck when played', async () => {
        const s = await playDeadHand(['adder', 'elk', 'hawk', 'raven', 'salmon']);
        expect(s.hand('player')).toEqual(['salmon', 'raven', 'hawk', 'elk']);
        expect(s.fight.players.player.deckSizes).toEqual({ main: 1, side: 1 });
    });

    it('draws what is left when your deck has fewer than 4 cards', async () => {
        const s = await playDeadHand(['adder', 'elk']);
        expect(s.hand('player')).toEqual(['elk', 'adder']);
    });
});

sigil('drawRabbit', () => {
    it('adds a Rabbit to your hand when played', async () => {
        const s = scenario({ hands: { player: ['warren'] }, field: { player: ['squirrel'] } });
        await playWithSacs(s, 0, 1, [0]);
        expect(s.hand('player')).toEqual(['rabbit']);
    });
});

sigil('evolve', () => {
    it('grows into its evolution after a turn on the board', async () => {
        const s = scenario({ field: { player: ['elkCub'] }, decks: { opposing: { side: ['squirrel'] } } });
        await ringBell(s);
        await s.act('opposing', { type: 'draw', deck: 'side' });
        expect(s.printAt('player', 1) ?? s.printAt('player', 0)).toBe('elkCub');
        await ringBell(s);
        expect(s.fight.field.player.find(c => c)?.print).toBe('elk');
    });
});

sigil('fourBones', () => {
    it('awards 4 bones instead of 1 when it dies', async () => {
        const s = scenario({ field: { player: ['ratKing'] } });
        await s.act('player', { type: 'hammer', lane: 0 });
        expect(s.fight.players.player.bones).toBe(4);
    });
});

sigil('frozen', () => {
    it('is replaced by the creature inside when it perishes', async () => {
        const s = scenario({ field: { player: ['draugr'] } });
        await s.act('player', { type: 'hammer', lane: 0 });
        expect(s.printAt('player', 0)).toBe('skeleton');
    });

    it('is replaced by the creature inside when it is sacrificed', async () => {
        const s = scenario({ ruleset: 'rescrypted', hands: { player: ['mountainGoat'] }, field: { player: ['draugr', 'draugr'] } });
        await playWithSacs(s, 0, 2, [0, 1]);
        expect(s.fight.field.player.map(card => card?.print)).toEqual(['skeleton', 'skeleton', 'mountainGoat', undefined]);
    });

    it('can\'t be sacrificed on a full board unless another space opens up', async () => {
        const s = scenario({ ruleset: 'rescrypted', hands: { player: ['mountainGoat'] }, field: { player: ['draugr', 'draugr', 'squirrel', 'squirrel'] } });
        await expect(s.act('player', { type: 'play', card: 0, lane: 0, sacs: [0, 1] })).rejects.toThrow('no space left');
        await playWithSacs(s, 0, 2, [0, 2]);
        expect(s.fight.field.player.map(card => card?.print)).toEqual(['skeleton', 'draugr', 'mountainGoat', 'squirrel']);
    });
});

sigil('gainBattery', () => {
    it('gives an Energy Cell when played', async () => {
        const s = scenario({ hands: { player: ['energyBot'] }, energy: { player: 2 } });
        await s.act('player', { type: 'play', card: 0, lane: 0 });
        expect(s.fight.players.player.energy).toEqual([2, 3]);
    });
});

sigil('hoarder', () => {
    it('lets you pick a card from your deck to draw when played', async () => {
        const s = scenario({
            hands: { player: ['magpie'] },
            field: { player: ['squirrel', 'squirrel'] },
            decks: { player: { main: ['stoat', 'wolf'] } },
        });
        await playWithSacs(s, 0, 2, [0, 1]);
        await s.respond('player', { type: 'chooseDraw', idx: 0 });
        expect(s.hand('player')).toEqual(['stoat']);
    });
});

sigil('leader', () => {
    it('gives adjacent creatures 1 power', () => {
        const s = scenario({ field: { player: ['stoat', 'alpha', 'stoat', 'stoat'], opposing: [null, 'stoat'] } });
        expect([0, 1, 2, 3].map(lane => s.powerAt('player', lane))).toEqual([2, 1, 2, 1]);
        expect(s.powerAt('opposing', 1)).toBe(1);
    });
});

sigil('looter', () => {
    it('draws a card for each point of direct damage', async () => {
        const s = scenario({ field: { player: ['masterOB'] }, decks: { player: { main: ['stoat', 'wolf'] } } });
        s.at('player', 0)!.state.power = 2;
        await ringBell(s);
        expect(s.hand('player')).toEqual(['wolf', 'stoat']);
    });
});

sigil('manyLives', () => {
    it('does not perish when sacrificed', async () => {
        const s = scenario({ hands: { player: ['stoat'] }, field: { player: ['cat'] } });
        await playWithSacs(s, 0, 1, [0]);
        expect(s.printAt('player', 0)).toBe('cat');
        expect(s.printAt('player', 1)).toBe('stoat');
    });
});

sigil('sentry', () => {
    it('deals 1 damage to a card played opposite it', async () => {
        const s = scenario({ turn: 'opposing', hands: { opposing: ['squirrel'] }, field: { player: ['sentryBot'] } });
        await s.act('opposing', { type: 'play', card: 0, lane: 0 });
        expect(s.printAt('opposing', 0)).toBeNull();
    });

    it('deals 1 damage to a card that moves opposite it', async () => {
        const s = scenario({ turn: 'opposing', field: { player: [null, 'sentryBot'], opposing: ['elk'] } });
        await ringBell(s);
        expect(s.printAt('opposing', 1)).toBe('elk');
        expect(s.at('opposing', 1)!.state.health).toBe(3);
    });

    it('deals 1 damage to a card with Hefty that moves opposite it', async () => {
        const s = scenario({ turn: 'opposing', field: { player: [null, 'sentryBot'], opposing: ['mooseBuck'] } });
        await ringBell(s);
        expect(s.printAt('opposing', 1)).toBe('mooseBuck');
        expect(s.at('opposing', 1)!.state.health).toBe(6);
    });

    it('deals 1 damage to a card that Hefty pushes opposite it, and none to the others', async () => {
        const s = scenario({ turn: 'opposing', field: { player: [null, null, 'sentryBot'], opposing: ['mooseBuck', 'grizzly', null, 'grizzly'] } });
        const { health } = s.at('opposing', 1)!.state;
        await ringBell(s);
        expect(s.fight.field.opposing.map(card => card?.print ?? null)).toEqual([null, 'mooseBuck', 'grizzly', 'grizzly']);
        expect(s.at('opposing', 1)!.state.health).toBe(7);
        expect(s.at('opposing', 2)!.state.health).toBe(health - 1);
        expect(s.at('opposing', 3)!.state.health).toBe(health);
    });

    it('ignores Hefty when there is no room to push', async () => {
        const s = scenario({
            turn: 'opposing',
            field: { player: ['sentryBot', 'sentryBot', 'sentryBot', 'sentryBot'], opposing: ['mooseBuck', 'grizzly', 'grizzly', 'grizzly'] },
        });
        await ringBell(s);
        expect(s.eventsOfType('attack').filter(event => event.from[0] === 'player')).toEqual([]);
    });

    it('ignores Hefty on its own side', async () => {
        const s = scenario({ field: { player: ['mooseBuck', null, 'sentryBot'], opposing: [null, null, 'grizzly'] } });
        await ringBell(s);
        expect(s.eventsOfType('attack').filter(event => event.damage === 1)).toEqual([]);
    });

    it('ignores a card that fails to move opposite it', async () => {
        const s = scenario({
            turn: 'opposing',
            hands: { opposing: ['shutterbug'] },
            energy: { opposing: 6 },
            field: { player: ['bolthound', 'grizzly'] },
        });
        await s.act('opposing', { type: 'play', card: 0, lane: 1 });
        expect(s.eventsOfType('move')).toMatchObject([{ failed: true }]);
        expect(s.eventsOfType('attack')).toEqual([]);
        expect(s.printAt('player', 0)).toBe('bolthound');
        expect(s.printAt('player', 1)).toBe('grizzly');
    });
});

sigil('sharp', () => {
    it('deals 1 damage back to a card that strikes it', async () => {
        const s = scenario({ field: { player: ['stoat'], opposing: ['porcupine'] } });
        await ringBell(s);
        expect(s.at('player', 0)!.state.health).toBe(2);
        expect(s.at('opposing', 0)!.state.health).toBe(1);
    });

    it('deals its damage before it dies to a killing blow', async () => {
        const s = scenario({ field: { player: ['stoat'], opposing: ['porcupine'] } });
        s.at('opposing', 0)!.state.health = 1;
        await ringBell(s);
        expect(s.at('player', 0)!.state.health).toBe(2);
        expect(s.printAt('opposing', 0)).toBeNull();
        expect(s.events.filter(event => event.type === 'attack' || event.type === 'perish').map(event => event.type)).toEqual(['attack', 'attack', 'perish']);
    });

    it('kills a Mantis God that kills it, ending its other strikes', async () => {
        const s = scenario({ field: { player: [null, 'mantisGod'], opposing: [null, 'porcupine', 'grizzly'] } });
        s.at('opposing', 1)!.state.health = 1;
        await ringBell(s);
        expect(s.printAt('player', 1)).toBeNull();
        expect(s.printAt('opposing', 1)).toBeNull();
        expect(s.at('opposing', 2)!.state.health).toBe(6);
    });

    it('lets the second hit of Double Strike go direct after the first kills it', async () => {
        const s = scenario({ field: { player: ['stoat'], opposing: ['porcupine'] } });
        s.addSigils('player', 0, 'doubleAttack');
        s.at('opposing', 0)!.state.health = 1;
        await ringBell(s);
        expect(s.at('player', 0)!.state.health).toBe(2);
        expect(s.fight.points.player).toBe(1);
    });

    it('stops once a card with it has died to another card with it', async () => {
        const s = scenario({ field: { player: ['urayuli'], opposing: ['porcupine'] } });
        s.addSigils('player', 0, 'sharp');
        await ringBell(s);
        expect(s.at('player', 0)!.state.health).toBe(6);
        expect(s.printAt('opposing', 0)).toBeNull();
        expect(s.fight.points).toEqual({ player: 0, opposing: 0 });
    });
});

sigil('sniper', () => {
    it('lets you choose which opposing space to strike', async () => {
        const s = scenario({ field: { player: ['sniperBot'], opposing: ['grizzly', null, 'stoat'] } });
        await ringBell(s);
        expect(s.host.waitingFor?.req.type).toBe('pick');
        await s.respond('player', { type: 'pick', idx: 2 });
        expect(s.at('opposing', 2)!.state.health).toBe(2);
        expect(s.at('opposing', 0)!.state.health).toBe(6);
    });
});

sigil('stinky', () => {
    it('lowers the opposing creature\'s power by 1', () => {
        const s = scenario({ field: { player: ['skunk', 'stoat'], opposing: ['wolf', 'wolf'] } });
        expect(s.powerAt('opposing', 0)).toBe(2);
        expect(s.powerAt('opposing', 1)).toBe(3);
    });
});

sigil('strafe', () => {
    it('moves one space at the end of its owner\'s turn', async () => {
        const s = scenario({ field: { player: ['elk'] } });
        await ringBell(s);
        expect(s.printAt('player', 1)).toBe('elk');
    });

    it('turns around at the edge of the board', async () => {
        const s = scenario({ field: { player: [null, null, null, 'elk'] } });
        await ringBell(s);
        expect(s.printAt('player', 2)).toBe('elk');
    });

    it('stays put at the end of the opponent\'s turn', async () => {
        const s = scenario({ field: { opposing: ['elk'] } });
        await ringBell(s);
        expect(s.printAt('opposing', 0)).toBe('elk');
    });
});

sigil('skeletonStrafe', () => {
    it('moves and leaves a Skeleton behind', async () => {
        const s = scenario({ field: { player: ['ghostShip'] } });
        await ringBell(s);
        expect(s.fight.field.player.map(c => c?.print ?? null)).toEqual(['skeleton', 'ghostShip', null, null]);
    });

    it('leaves a 2/1 in imfComp and a 1/1 in vanilla', async () => {
        for (const [ruleset, power] of [['imfComp', 2], ['vanilla', 1]] as const) {
            const s = scenario({ ruleset, field: { player: ['ghostShip'] } });
            await ringBell(s);
            expect(s.powerAt('player', 0)).toBe(power);
            expect(s.at('player', 0)!.state.health).toBe(1);
        }
    });
});

sigil('squirrelStrafe', () => {
    it('moves and leaves a Squirrel behind', async () => {
        const s = scenario({ field: { player: ['squirrelBall'] } });
        await ringBell(s);
        expect(s.fight.field.player.map(c => c?.print ?? null)).toEqual(['squirrel', 'squirrelBall', null, null]);
    });

    it('does nothing at the end of the opponent\'s turn', async () => {
        const s = scenario({ field: { opposing: ['squirrelBall'] } });
        await ringBell(s);
        expect(s.fight.field.opposing.map(c => c?.print ?? null)).toEqual(['squirrelBall', null, null, null]);
    });
});

sigil('strafePush', () => {
    it('moves and pushes the card in front of it', async () => {
        const s = scenario({ field: { player: ['mooseBuck', 'stoat'] } });
        await ringBell(s);
        expect(s.fight.field.player.map(c => c?.print ?? null)).toEqual([null, 'mooseBuck', 'stoat', null]);
    });
});

sigil('twoSacs', () => {
    it('counts as 2 blood when sacrificed', async () => {
        const s = scenario({ hands: { player: ['wolf'] }, field: { player: ['meatbot'] } });
        await playWithSacs(s, 0, 0, [0]);
        expect(s.printAt('player', 0)).toBe('wolf');
    });

    it('is not enough for a 3 blood card', async () => {
        const s = scenario({ hands: { player: ['grizzly'] }, field: { player: ['meatbot'] } });
        await expect(playWithSacs(s, 0, 0, [0])).rejects.toThrow();
    });
});

sigil('threeSacs', () => {
    it('counts as 3 blood when sacrificed', async () => {
        const s = scenario({ ruleset: 'vanilla', hands: { player: ['grizzly'] }, field: { player: ['pharoahsPets'] } });
        await playWithSacs(s, 0, 1, [0]);
        expect(s.printAt('player', 1)).toBe('grizzly');
    });
});

sigil('bistrike', () => {
    it('strikes the spaces left and right of the one across', async () => {
        const s = scenario({ field: { player: [null, 'mantis'], opposing: [null, 'grizzly'] } });
        await ringBell(s);
        expect(s.fight.points.player).toBe(2);
        expect(s.at('opposing', 1)!.state.health).toBe(6);
    });
});

sigil('tristrike', () => {
    it('strikes left, right and across', async () => {
        const s = scenario({ field: { player: [null, 'mantisGod'], opposing: [null, 'grizzly'] } });
        await ringBell(s);
        expect(s.fight.points.player).toBe(2);
        expect(s.at('opposing', 1)!.state.health).toBe(5);
    });
});

sigil('unkillable', () => {
    it('returns a copy to your hand when it perishes', async () => {
        const s = scenario({ field: { player: ['cockroach'] } });
        await s.act('player', { type: 'hammer', lane: 0 });
        expect(s.hand('player')).toEqual(['cockroach']);
    });
});

sigil('voidDamage', () => {
    it('cannot be attacked', async () => {
        const s = scenario({ turn: 'opposing', field: { player: ['forceMage'], opposing: ['wolf'] } });
        await ringBell(s);
        expect(s.printAt('player', 0)).toBe('forceMage');
        expect(s.fight.points.opposing).toBe(0);
    });
});

sigil('waterborne', () => {
    it('lets attacks go straight through on the opponent\'s turn', async () => {
        const s = scenario({
            field: { player: ['greatWhite'], opposing: ['grizzly'] },
            decks: { opposing: { side: ['squirrel'] } },
        });
        await ringBell(s); // Great White hits the Grizzly for 4
        await s.act('opposing', { type: 'draw', deck: 'side' });
        await ringBell(s); // Grizzly's attack passes under the submerged Great White
        expect(s.at('player', 0)!.state.health).toBe(2);
        expect(s.fight.points.opposing).toBe(4);
    });
});

sigil('waterborneTentacle', () => {
    it('submerges on the opponent\'s turn like Waterborne', async () => {
        const s = scenario({ field: { player: ['kraken'], opposing: ['stoat'] }, decks: { opposing: { side: ['squirrel'] } } });
        await ringBell(s);
        expect(s.at('player', 0)!.state.flipped).toBe(true);
    });
});

sigil('buffGems', () => {
    it('gives your Mox cards 1 power', () => {
        const s = scenario({ field: { player: ['orangeMage', 'moxG'], opposing: ['moxG'] } });
        expect(s.powerAt('player', 1)).toBe(1);
        expect(s.powerAt('opposing', 0)).toBe(0);
    });
});

sigil('dropRubyOnDeath', () => {
    it('is replaced by a Ruby Mox when it perishes', async () => {
        const s = scenario({ field: { player: ['rubyGolem'] } });
        await s.act('player', { type: 'hammer', lane: 0 });
        expect(s.printAt('player', 0)).toBe('moxO');
    });
});

for (const [id, gem, card] of [
    ['gainGemGreen', 'moxG', 'juniorSage'],
    ['gainGemOrange', 'moxO', 'mageKnight'],
    ['gainGemBlue', 'moxB', 'hoverMage'],
] as const) {
    sigil(id, () => {
        it('pays for a Mox cost while on the board', async () => {
            const s = scenario({ hands: { player: [card] }, field: { player: [gem] } });
            await s.act('player', { type: 'play', card: 0, lane: 1 });
            expect(s.printAt('player', 1)).toBe(card);
        });

        it('a Mox card cannot be played without it', async () => {
            const s = scenario({ hands: { player: [card] } });
            await expect(s.act('player', { type: 'play', card: 0, lane: 1 })).rejects.toThrow();
        });
    });
}

sigil('gainGemAll', () => {
    it('provides all three gems', async () => {
        const s = scenario({ hands: { player: ['masterOB'] }, field: { player: ['moxAll'] } });
        await s.act('player', { type: 'play', card: 0, lane: 1 });
        expect(s.printAt('player', 1)).toBe('masterOB');
    });
});

sigil('gemsDraw', () => {
    it('draws a card for each color of gem you have when played', async () => {
        const s = scenario({
            hands: { player: ['blueMage'] },
            field: { player: ['moxB', 'moxG', 'moxG'] },
            decks: { player: { main: ['stoat', 'wolf', 'adder'] } },
        });
        await s.act('player', { type: 'play', card: 0, lane: 3 });
        expect(s.hand('player')).toEqual(['adder', 'wolf']);
    });
});

sigil('gemDependant', () => {
    it('perishes by the end of the turn once its owner has no Mox cards', async () => {
        const s = scenario({ field: { player: ['moxO', 'gemFiend'] } });
        await s.act('player', { type: 'hammer', lane: 0 });
        await ringBell(s);
        expect(s.printAt('player', 1)).toBe(null);
    });

    it('survives while a Mox card is on its side', async () => {
        const s = scenario({ field: { player: ['moxO', 'gemFiend'] } });
        await ringBell(s);
        expect(s.printAt('player', 1)).toBe('gemFiend');
    });
});

sigil('activatedStatsUp', () => {
    it('spends 3 bones for +1/+1', async () => {
        const s = scenario({ field: { player: ['boneHeap'] }, bones: { player: 3 } });
        await s.act('player', { type: 'activate', lane: 0, sigil: 'activatedStatsUp' });
        expect(s.fight.players.player.bones).toBe(0);
        expect(s.powerAt('player', 0)).toBe(1);
        expect(s.at('player', 0)!.state.health).toBe(2);
    });

    it('costs Gourmage 2 bones in both rulesets', async () => {
        for (const ruleset of ['imfComp', 'vanilla'] as const) {
            const s = scenario({ ruleset, field: { player: ['gourmage'] }, bones: { player: 3 } });
            await s.act('player', { type: 'activate', lane: 0, sigil: 'activatedStatsUp' });
            expect(s.fight.players.player.bones).toBe(1);
        }
    });

    it('is refused without enough bones', async () => {
        const s = scenario({ field: { player: ['boneHeap'] }, bones: { player: 2 } });
        await expect(s.act('player', { type: 'activate', lane: 0, sigil: 'activatedStatsUp' })).rejects.toThrow();
    });

    it('does not keep power from Leader or lost to Stinky', async () => {
        const s = scenario({ field: { player: ['boneHeap', 'alpha'] }, bones: { player: 6 } });
        for (const power of [1, 2]) {
            await s.act('player', { type: 'activate', lane: 0, sigil: 'activatedStatsUp' });
            expect(s.at('player', 0)!.state.power).toBe(power);
            expect(s.powerAt('player', 0)).toBe(power + 1);
        }

        const stunk = scenario({ field: { player: ['boneHeap'], opposing: ['stoat'] }, bones: { player: 3 } });
        stunk.at('player', 0)!.state.power = 1;
        stunk.addSigils('opposing', 0, 'stinky');
        await stunk.act('player', { type: 'activate', lane: 0, sigil: 'activatedStatsUp' });
        expect(stunk.at('player', 0)!.state.power).toBe(2);
        expect(stunk.powerAt('player', 0)).toBe(1);
    });
});

sigil('activatedStatsUpEnergy', () => {
    it('spends 3 energy for +1/+1', async () => {
        const s = scenario({ field: { player: ['stimMage'] }, energy: { player: 3 } });
        await s.act('player', { type: 'activate', lane: 0, sigil: 'activatedStatsUpEnergy' });
        expect(s.fight.players.player.energy[0]).toBe(0);
        expect(s.powerAt('player', 0)).toBe(1);
        expect(s.at('player', 0)!.state.health).toBe(3);
    });

    it('does not keep power from Leader or lost to Stinky', async () => {
        const s = scenario({ field: { player: ['stimMage', 'alpha'] }, energy: { player: 6 } });
        for (const power of [1, 2]) {
            await s.act('player', { type: 'activate', lane: 0, sigil: 'activatedStatsUpEnergy' });
            expect(s.at('player', 0)!.state.power).toBe(power);
            expect(s.powerAt('player', 0)).toBe(power + 1);
        }

        const stunk = scenario({ field: { player: ['stimMage'], opposing: ['stoat'] }, energy: { player: 3 } });
        stunk.at('player', 0)!.state.power = 1;
        stunk.addSigils('opposing', 0, 'stinky');
        await stunk.act('player', { type: 'activate', lane: 0, sigil: 'activatedStatsUpEnergy' });
        expect(stunk.at('player', 0)!.state.power).toBe(2);
        expect(stunk.powerAt('player', 0)).toBe(1);
    });
});

sigil('activatedEnergyToBones', () => {
    it('turns 1 energy into 1 bone', async () => {
        const s = scenario({ field: { player: ['bonelordHorn'] }, energy: { player: 1 } });
        await s.act('player', { type: 'activate', lane: 0, sigil: 'activatedEnergyToBones' });
        expect(s.fight.players.player.energy[0]).toBe(0);
        expect(s.fight.players.player.bones).toBe(1);
    });
});

sigil('activatedDiceRollEnergy', () => {
    it('spends 2 energy to set power between 1 and 6', async () => {
        const s = scenario({ field: { player: ['gamblobot'] }, energy: { player: 2 } });
        await s.act('player', { type: 'activate', lane: 0, sigil: 'activatedDiceRollEnergy' });
        expect(s.fight.players.player.energy[0]).toBe(0);
        const power = s.powerAt('player', 0)!;
        expect(power).toBeGreaterThanOrEqual(1);
        expect(power).toBeLessThanOrEqual(6);
    });
});

sigil('activatedDrawSkeleton', () => {
    it('spends 2 bones to add a Withered Corpse to your hand', async () => {
        const s = scenario({ field: { player: ['tombRobber'] }, bones: { player: 2 } });
        await s.act('player', { type: 'activate', lane: 0, sigil: 'activatedDrawSkeleton' });
        expect(s.fight.players.player.bones).toBe(0);
        expect(s.hand('player')).toEqual(['witheredCorpse']);
    });
});

sigil('activatedSacrificeDraw', () => {
    it('with a Blue gem, destroys itself to draw 3 cards', async () => {
        const s = scenario({
            field: { player: ['masterBG', 'moxB'] },
            decks: { player: { main: ['stoat', 'wolf', 'adder', 'elk'] } },
        });
        await s.act('player', { type: 'activate', lane: 0, sigil: 'activatedSacrificeDraw' });
        expect(s.printAt('player', 0)).toBeNull();
        expect(s.hand('player')).toEqual(['elk', 'adder', 'wolf']);
    });

    it('is refused without a Blue gem', async () => {
        const s = scenario({ field: { player: ['masterBG'] }, decks: { player: { main: ['stoat'] } } });
        await expect(s.act('player', { type: 'activate', lane: 0, sigil: 'activatedSacrificeDraw' })).rejects.toThrow();
    });
});

sigil('activatedDealDamage', () => {
    it('spends 1 energy to deal 1 damage to the card across', async () => {
        const s = scenario({ field: { player: ['plasmaJimmy'], opposing: ['stoat'] }, energy: { player: 1 } });
        await s.act('player', { type: 'activate', lane: 0, sigil: 'activatedDealDamage' });
        expect(s.fight.players.player.energy[0]).toBe(0);
        expect(s.at('opposing', 0)!.state.health).toBe(2);
    });
});

sigil('conduitGainEnergy', () => {
    /** Plays the player's turn and the opponent's, so the player's next turn has started. */
    async function fullRound(s: Scenario) {
        await ringBell(s);
        await s.act('opposing', { type: 'draw', deck: 'side' });
        await ringBell(s);
    }
    const decks = { opposing: { side: ['squirrel'] } };

    // Max energy also goes up by 1 at the start of every turn on its own.
    it('raises max energy by 3 when it completes a circuit', async () => {
        const s = scenario({ field: { player: ['conduitEnergy', null, null, 'nullConduit'] }, decks });
        await fullRound(s);
        expect(s.fight.players.player.energy[1]).toBe(4);
    });

    it('does nothing without a circuit', async () => {
        const s = scenario({ field: { player: ['conduitEnergy'] }, decks });
        await fullRound(s);
        expect(s.fight.players.player.energy[1]).toBe(1);
    });
});

sigil('conduitGainPower', () => {
    it('gives other creatures inside its circuit 1 power', () => {
        const s = scenario({ field: { player: ['conduitPower', 'stoat', 'stoat', 'nullConduit'] } });
        expect(s.powerAt('player', 1)).toBe(2);
        expect(s.powerAt('player', 2)).toBe(2);
        expect(s.powerAt('player', 0)).toBe(0);
    });

    it('gives nothing without a circuit', () => {
        const s = scenario({ field: { player: ['conduitPower', 'stoat'] } });
        expect(s.powerAt('player', 1)).toBe(1);
    });
});

sigil('conduitSpawner', () => {
    it('fills empty spaces in its circuit with Leaping Bots at the end of its owner\'s turn', async () => {
        const s = scenario({ field: { player: ['conduitFactory', null, 'stoat', 'nullConduit'] } });
        await ringBell(s);
        expect(s.fight.field.player.map(c => c?.print ?? null)).toEqual(['conduitFactory', 'leapingBot', 'stoat', 'nullConduit']);
    });
});

sigil('vampiric', () => {
    it('gains 1 health when it damages a card', async () => {
        const s = scenario({ field: { player: ['grizzly'], opposing: ['urayuli'] } });
        s.addSigils('player', 0, 'vampiric');
        s.at('player', 0)!.state.health = 2;
        await ringBell(s);
        expect(s.at('opposing', 0)!.state.health).toBe(3);
        expect(s.at('player', 0)!.state.health).toBe(3);
    });
});

describe('coverage', () => {
    it('every sigil has a test', () => {
        const missing = Object.keys(sigilInfos).filter(id => !tested.has(id) && !Object.hasOwn(rescryptedSigils, id));
        expect(missing).toEqual([]);
    });
});
