import { describe, expect, it } from 'vitest';
import { Scenario, scenario } from './harness';
import { checkInvariants } from './invariants';

// Each test reproduces a bug that an earlier commit fixed, so it can't come back unnoticed.

describe('death drops', () => {
    // cb7052f: Frozen Away used `transform` on the now-empty lane, so nothing appeared
    it('Draugr leaves a Skeleton when it dies', async () => {
        const s = scenario({ field: { player: [null, 'draugr'] } });
        await s.act('player', { type: 'hammer', lane: 1 });
        expect(s.printAt('player', 1)).toBe('skeleton');
    });

    // cb7052f: Ruby Golem's drop ran postSettle, after another effect could take the lane
    it('Ruby Golem leaves an Orange Mox when it dies', async () => {
        const s = scenario({ field: { player: [null, 'rubyGolem'] } });
        await s.act('player', { type: 'hammer', lane: 1 });
        expect(s.printAt('player', 1)).toBe('moxO');
    });

    // f0d15a6: death drops have to run after Double Death re-plays the card
    it('Draugr still leaves a Skeleton next to a Necromancer', async () => {
        const s = scenario({ field: { player: ['necromancer', 'draugr'] } });
        await s.act('player', { type: 'hammer', lane: 1 });
        expect(s.printAt('player', 1)).toBe('skeleton');
        expect(s.eventsOfType('perish').filter(e => e.pos[1] === 1)).toHaveLength(2);
        expect(checkInvariants(s.host)).toEqual([]);
    });

    it('Ruby Golem still leaves an Orange Mox next to a Necromancer', async () => {
        const s = scenario({ field: { player: ['necromancer', 'rubyGolem'] } });
        await s.act('player', { type: 'hammer', lane: 1 });
        expect(s.printAt('player', 1)).toBe('moxO');
        expect(checkInvariants(s.host)).toEqual([]);
    });
});

describe('Double Death', () => {
    // 6164631: the re-played card was the Necromancer itself instead of the card that died
    it('re-plays the card that died, then kills it again', async () => {
        const s = scenario({ field: { player: ['necromancer', 'stoat'] } });
        await s.act('player', { type: 'hammer', lane: 1 });

        const replays = s.eventsOfType('play').filter(e => e.transient);
        expect(replays).toHaveLength(1);
        expect(replays[0].card.print).toBe('stoat');
        expect(s.eventsOfType('perish').map(e => e.cause)).toEqual(['hammer', 'transient']);
        expect(s.printAt('player', 1)).toBeNull();
        expect(s.fight.players.player.bones).toBe(2);
    });

    // dcf67f0: it also triggered for opposing cards and for the Necromancer's own death
    it('ignores cards on the other side', async () => {
        const s = scenario({
            turn: 'opposing',
            field: { player: ['necromancer'], opposing: [null, 'stoat'] },
        });
        await s.act('opposing', { type: 'hammer', lane: 1 });
        expect(s.eventsOfType('perish')).toHaveLength(1);
        expect(s.fight.players.opposing.bones).toBe(1);
    });

    it('ignores its own death', async () => {
        const s = scenario({ field: { player: ['necromancer'] } });
        await s.act('player', { type: 'hammer', lane: 0 });
        expect(s.eventsOfType('perish')).toHaveLength(1);
        expect(s.eventsOfType('play')).toHaveLength(0);
    });
});

describe('Hoarder', () => {
    // Blood costs take two actions: sacrifice first, then place the card.
    const playMagpie = async (s: Scenario) => {
        await s.act('player', { type: 'play', card: 0, lane: 2, sacs: [0, 1] });
        await s.act('player', { type: 'play', card: 0, lane: 2 });
    };

    // e5c569f: an empty deck still sent a request, and the chosen card wasn't removed from the deck
    it('does not ask to choose from an empty deck', async () => {
        const s = scenario({ hands: { player: ['magpie'] }, field: { player: ['squirrel', 'squirrel'] } });
        await playMagpie(s);
        expect(s.host.waitingFor).toBeNull();
        expect(s.eventsOfType('request')).toHaveLength(0);
        expect(s.printAt('player', 2)).toBe('magpie');
    });

    it('draws exactly the chosen card and removes it from the deck', async () => {
        const s = scenario({
            hands: { player: ['magpie'] },
            field: { player: ['squirrel', 'squirrel'] },
            decks: { player: { main: ['stoat', 'wolf', 'adder'] } },
        });
        await playMagpie(s);
        expect(s.host.waitingFor?.req).toEqual({ type: 'chooseDraw', deck: 'main', choices: [0, 1, 2] });

        // Pick the middle card so a plain "draw from the top" would get it wrong.
        await s.respond('player', { type: 'chooseDraw', idx: 1 });
        expect(s.hand('player')).toEqual(['wolf']);
        expect(s.host.decks.player.main).toEqual([0, 2]);
        expect(s.host.waitingFor).toBeNull();
        expect(checkInvariants(s.host)).toEqual([]);
    });

    // handleResponse didn't await onResponse, so this error became an unhandled rejection
    // and the bad response was accepted anyway.
    it('rejects a card that was not offered', async () => {
        const s = scenario({
            hands: { player: ['magpie'] },
            field: { player: ['squirrel', 'squirrel'] },
            decks: { player: { main: ['stoat', 'wolf', 'adder'] } },
        });
        await playMagpie(s);
        const req = s.host.waitingFor?.req;

        const err = await s.respond('player', { type: 'chooseDraw', idx: 5 }).catch(e => e);
        expect(err.type).toBe('InvalidAction');
        expect(s.host.waitingFor?.req).toEqual(req);
        expect(s.hand('player')).toEqual([]);
        expect(s.host.decks.player.main).toEqual([0, 1, 2]);
    });
});

describe('Fledgling', () => {
    // a2fbfff: damage taken before evolving was healed by the evolution
    it('keeps damage when it evolves', async () => {
        const s = scenario({ turn: 'opposing', field: { player: ['wolfCub'] } });
        s.at('player', 0)!.state.health = 1; // Wolf Cub is 1/2, so it has taken 1 damage

        await s.run({ type: 'phase', phase: 'pre-turn', side: 'player' });
        expect(s.printAt('player', 0)).toBe('wolf');
        expect(s.at('player', 0)!.state.health).toBe(1); // Wolf is 3/2, minus the 1 damage
    });

    it('does not evolve on the opponent\'s turn', async () => {
        const s = scenario({ field: { opposing: ['wolfCub'] } });
        await s.run({ type: 'phase', phase: 'pre-turn', side: 'player' });
        expect(s.printAt('opposing', 0)).toBe('wolfCub');
    });
});

describe('Guardian', () => {
    // a6342ba: it tried to move into the lane it was already in
    it('stays put when a card is played directly across from it', async () => {
        const s = scenario({ hands: { player: ['squirrel'] }, field: { opposing: [null, 'bloodhound'] } });
        await s.act('player', { type: 'play', card: 0, lane: 1 });
        expect(s.eventsOfType('move')).toHaveLength(0);
        expect(s.printAt('opposing', 1)).toBe('bloodhound');
    });

    it('moves to block a card played across an empty space', async () => {
        const s = scenario({ hands: { player: ['squirrel'] }, field: { opposing: [null, 'bloodhound'] } });
        await s.act('player', { type: 'play', card: 0, lane: 3 });
        expect(s.printAt('opposing', 1)).toBeNull();
        expect(s.printAt('opposing', 3)).toBe('bloodhound');
    });
});

describe('Looter', () => {
    // ca3a259: Looter did nothing
    it('draws one card per point of direct damage', async () => {
        const s = scenario({
            field: { player: ['masterOB'] },
            decks: { player: { main: ['stoat', 'wolf', 'adder'] } },
        });
        await s.act('player', { type: 'bellRing' });
        expect(s.fight.points.player).toBe(1);
        expect(s.hand('player')).toEqual(['adder']);
    });

    it('draws when a card without Airborne hits an empty space', async () => {
        const s = scenario({
            ruleset: 'rescrypted',
            field: { player: ['bodySnatcher'] },
            decks: { player: { main: ['wolf', 'squirrelBall'] } },
        });
        await s.act('player', { type: 'bellRing' });
        expect(s.fight.points.player).toBe(1);
        expect(s.hand('player')).toEqual(['squirrelBall']);
    });

    it('draws nothing when a card without Airborne kills its blocker', async () => {
        const s = scenario({
            ruleset: 'rescrypted',
            field: { player: ['bodySnatcher'], opposing: ['elkCub'] },
            decks: { player: { main: ['wolf'] } },
        });
        await s.act('player', { type: 'bellRing' });
        expect(s.printAt('opposing', 0)).toBeNull();
        expect(s.hand('player')).toEqual([]);
    });

    it('draws nothing when its attack is blocked', async () => {
        const s = scenario({
            field: { player: ['masterOB'], opposing: ['bullfrog'] },
            decks: { player: { main: ['stoat'] } },
        });
        await s.act('player', { type: 'bellRing' });
        expect(s.hand('player')).toEqual([]);
    });
});

describe('Detonator', () => {
    // 7b24fae: the explosion could hit the same card twice, or repeat forever
    it('deals its damage to adjacent and opposing cards when it dies', async () => {
        const s = scenario({
            field: { player: ['wolf', 'explodeBot', 'wolf'], opposing: [null, 'urayuli'] },
        });
        await s.act('player', { type: 'hammer', lane: 1 });
        expect(s.printAt('player', 0)).toBeNull(); // Wolf is 3/2
        expect(s.printAt('player', 2)).toBeNull();
        expect(s.at('opposing', 1)!.state.health).toBe(2); // Urayuli is 7/7
        expect(s.eventsOfType('shoot')).toHaveLength(3);
    });

    it('chains through neighbouring Detonators without looping', async () => {
        const s = scenario({ field: { player: ['explodeBot', 'explodeBot', 'explodeBot', 'explodeBot'] } });
        await s.act('player', { type: 'hammer', lane: 0 });
        expect(s.fight.field.player).toEqual([null, null, null, null]);
        expect(checkInvariants(s.host)).toEqual([]);
    });
});

// Bugs found by the random games.
describe('random game finds', () => {
    it('Dam Builder on an edge lane only builds inside the board', async () => {
        const s = scenario({ hands: { player: ['beaver'] }, field: { player: ['squirrel', 'squirrel', null, null] } });
        await s.act('player', { type: 'play', card: 0, lane: 3, sacs: [0] });
        await s.act('player', { type: 'play', card: 0, lane: 3 });
        expect(s.printAt('player', 2)).toBe('dam');
        expect(Object.keys(s.fight.field.player)).toEqual(['0', '1', '2', '3']);
    });

    it('Bellist on the first lane only builds inside the board', async () => {
        const s = scenario({ hands: { player: ['theDaus'] }, field: { player: [null, null, 'squirrel', 'squirrel'] } });
        await s.act('player', { type: 'play', card: 0, lane: 0, sacs: [2, 3] });
        await s.act('player', { type: 'play', card: 0, lane: 0 });
        expect(s.printAt('player', 1)).toBe('chime');
        expect(Object.keys(s.fight.field.player)).toEqual(['0', '1', '2', '3']);
    });

    // The board UI blocks this with getRoomOnSac, but the engine accepts it and the player is
    // then stuck: they must play the card and have nowhere to put it.
    it('refuses a sacrifice that leaves no room for the card', async () => {
        const s = scenario({ hands: { player: ['stoat'] }, field: { player: ['cat', 'squirrel', 'squirrel', 'squirrel'] } });
        await expect(s.act('player', { type: 'play', card: 0, lane: 0, sacs: [0] })).rejects.toThrow();
    });

    // It throws InvalidPositionAccess, which is treated as an internal engine error, instead of
    // rejecting the move like other "you can't do that" cases.
    it('Energy Gun with nothing across rejects the move as a player error', async () => {
        const s = scenario({ field: { player: ['plasmaJimmy'] }, energy: { player: 6 } });
        const err = await s.act('player', { type: 'activate', lane: 0, sigil: 'activatedDealDamage' }).catch(e => e);
        expect(err.type).toBe('InvalidAction');
    });
});

describe('Airborne', () => {
    // Repulsive on the card it flew over still cancelled the attack
    it('flies over a Repulsive card and hits directly', async () => {
        const s = scenario({ field: { player: ['starvation'], opposing: ['starvation'] } });
        s.addSigils('player', 0, 'airborne');
        await s.act('player', { type: 'bellRing' });
        expect(s.eventsOfType('attack')).toHaveLength(1);
        expect(s.at('opposing', 0)!.state.health).toBe(1);
        expect(checkInvariants(s.host)).toEqual([]);
    });

    it('works the same when the opponent attacks', async () => {
        const s = scenario({ turn: 'opposing', field: { player: ['starvation'], opposing: ['starvation'] } });
        s.addSigils('opposing', 0, 'airborne');
        await s.act('opposing', { type: 'bellRing' });
        expect(s.eventsOfType('attack')).toHaveLength(1);
        expect(s.at('player', 0)!.state.health).toBe(1);
    });

    it('is still blocked by Mighty Leap on a Repulsive card', async () => {
        const s = scenario({ field: { player: ['starvation'], opposing: ['starvation'] } });
        s.addSigils('player', 0, 'airborne');
        s.addSigils('opposing', 0, 'mightyLeap');
        await s.act('player', { type: 'bellRing' });
        expect(s.eventsOfType('attack')).toHaveLength(0);
    });
});

describe('pending choices', () => {
    // The engine took actions while a choice was pending: ringing the bell mid Hoarder pick ended the
    // turn and left the pick waiting on the opponent's turn.
    it('rejects actions until Hoarder\'s pick is made', async () => {
        const s = scenario({
            hands: { player: ['magpie'] },
            field: { player: ['squirrel', 'squirrel'] },
            decks: { player: { main: ['stoat', 'wolf', 'adder'] } },
        });
        await s.act('player', { type: 'play', card: 0, lane: 2, sacs: [0, 1] });
        await s.act('player', { type: 'play', card: 0, lane: 2 });
        expect(s.host.waitingFor).not.toBeNull();

        const err = await s.act('player', { type: 'bellRing' }).catch(e => e);
        expect(err.type).toBe('InvalidAction');
        expect(s.fight.turn.side).toBe('player');
        expect(checkInvariants(s.host)).toEqual([]);
    });
});
