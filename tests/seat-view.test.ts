import { describe, expect, it } from 'vitest';
import { getSeatView } from '@/lib/bot/view';
import { FIGHT_SIDES, FightSide, translateFight } from '@/lib/engine/Fight';
import { FightHost } from '@/lib/engine/Host';
import { getLegalMoves } from '@/lib/engine/moves';
import { oppositeSide } from '@/lib/engine/utils';
import { rulesets } from '@/lib/defs/prints';
import { clone } from '@/lib/utils';
import { scenario } from './harness';
import { sideOf } from './invariants';
import { playRandomGame } from './random-games';

const boards = async (games: number) => {
    const hosts: FightHost[] = [];
    for (let i = 0; i < games; i++) await playRandomGame(`view-${i}`, { onMove: before => void hosts.push(before) });
    return hosts;
};

/** The same game, with everything `side` can't see changed. */
function scramble(host: FightHost, side: FightSide): FightHost {
    const other = clone(host);
    const them = oppositeSide(side);
    const { prints } = rulesets[host.fight.opts.ruleset];
    other.seed = 'another seed';
    other.rolls = 99;
    other.nextUid = 9999;
    other.decks[side].main.reverse();
    other.decks[side].side.reverse();
    other.decks[them] = { main: [0], side: [] };
    other.fight.decks[them] = { main: ['mantis'], side: [] };
    other.fight.players[them].deckSizes = { main: 1, side: 0 };
    other.fight.hands[them] = other.fight.hands[them].map(() => ({
        print: 'mantis',
        state: { power: prints.mantis.power, health: 1, sigils: [] },
    }));
    if (other.fight.mustPlay[them] != null) other.fight.mustPlay[them] = null;
    const { waitingFor } = other;
    if (waitingFor?.side === them) {
        for (const req of [waitingFor.req, other.fight.waitingFor!.req]) if (req.type === 'chooseDraw') req.choices = [0];
        other.backlog = [];
    }
    return other;
}

describe('getSeatView', () => {
    it('is the same whatever the hidden cards are', async () => {
        for (const host of await boards(20))
            for (const side of FIGHT_SIDES) expect(getSeatView(scramble(host, side), side)).toEqual(getSeatView(host, side));
    });

    it('shows the public board as it is, without turning it around', async () => {
        for (const host of await boards(5)) {
            for (const side of FIGHT_SIDES) {
                const { fight, left } = getSeatView(host, side);
                expect(fight.field).toEqual(host.fight.field);
                expect(fight.points).toEqual(host.fight.points);
                expect(fight.turn).toEqual(host.fight.turn);
                expect(fight.hands[side]).toEqual(host.fight.hands[side]);
                expect(Object.keys(fight.hands)).toEqual([side]);
                expect(Object.keys(fight.decks)).toEqual([side]);
                expect(new Set(left.main)).toEqual(new Set(host.decks[side].main));
            }
        }
    });

    it('is enough to list your legal moves', async () => {
        for (const host of await boards(10)) {
            const side = sideOf(host);
            expect(getLegalMoves(getSeatView(host, side).fight, side)).toEqual(getLegalMoves(host.fight, side));
            expect(getLegalMoves(getSeatView(host, oppositeSide(side)).fight, oppositeSide(side))).toEqual([]);
        }
    });

    it('changes nothing in the game', async () => {
        const [host] = await boards(1);
        const before = clone(host);
        const view = getSeatView(host, 'player');
        view.fight.field.player[0] = null;
        view.fight.hands.player.length = 0;
        view.left.main.length = 0;
        expect(host).toEqual(before);
    });

    it('says what is waiting on your choice, but not on theirs', async () => {
        const s = scenario({ field: { opposing: [null, 'stoat'] }, turn: 'opposing' });
        s.addSigils('opposing', 1, 'sniper');
        await s.act('opposing', { type: 'bellRing' });
        const { pending } = getSeatView(s.host, 'opposing');
        expect(pending).toMatchObject({ sigil: 'sniper', event: { type: 'triggerAttack', pos: ['opposing', 1] } });
        expect(pending!.backlog).toEqual(clone(s.host.backlog));
        expect(getSeatView(s.host, 'player').pending).toBeNull();
    });

    it('hides opposing cards that are still on their way', async () => {
        const s = scenario({ field: { player: ['stoat'] }, hands: { opposing: ['mantis'] } });
        s.addSigils('player', 0, 'sniper');
        await s.act('player', { type: 'bellRing' });
        const card = s.fight.hands.opposing[0];
        s.host.backlog.unshift(
            { type: 'play', pos: ['opposing', 0], card, fromHand: ['opposing', 0] },
            { type: 'draw', side: 'opposing', card },
        );
        expect(JSON.stringify(getSeatView(s.host, 'player'))).not.toContain('mantis');
    });
});

describe('translateFight', () => {
    it('hides which cards the opponent is choosing from', async () => {
        const s = scenario({ hands: { player: ['stoat'] }, decks: { player: { main: ['stoat', 'mantis'] } } });
        s.fight.hands.player[0].state.sigils.push('hoarder');
        await s.run({ type: 'play', pos: ['player', 0], card: s.fight.hands.player[0], fromHand: ['player', 0] });
        const choices = (side: FightSide, hideOwn = false) => {
            const req = translateFight(s.fight, side, s.host.decks, hideOwn).waitingFor!.req;
            return req.type === 'chooseDraw' ? req.choices : null;
        };
        expect(choices('player')).toEqual([0, 1]);
        expect(choices('opposing')).toEqual([]);
        expect(choices('player', true)).toEqual([]); // watchers
    });
});
