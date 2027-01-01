import { describe, expect, it } from 'vitest';
import { Action, PlayerMessage } from '@/lib/engine/Actions';
import { initCardFromPrint } from '@/lib/engine/Card';
import { FightError } from '@/lib/engine/Errors';
import { FightSide } from '@/lib/engine/Fight';
import { FightHost, createTick } from '@/lib/engine/Host';
import { getLegalMoves } from '@/lib/engine/moves';
import { shuffleDecks } from '@/lib/engine/random';
import { handleMessage } from '@/lib/engine/Tick';
import { rulesets } from '@/lib/defs/prints';
import { Sigil, sigils } from '@/lib/defs/sigils';
import { clone } from '@/lib/utils';
import { scenario } from './harness';
import { sideOf } from './invariants';
import { playRandomGame } from './random-games';

const legal = (s: ReturnType<typeof scenario>, side: FightSide = 'player') => getLegalMoves(s.fight, side)
    .map(move => move.type === 'action' ? move.action : move.res);
const ofType = <T extends Action['type']>(s: ReturnType<typeof scenario>, type: T) => legal(s)
    .filter((move): move is Action<T> => move.type === type);

/** Every action worth trying: sacrifices are left out here, since the engine also takes wasteful ones. */
function allActions({ fight }: FightHost, side: FightSide): Action[] {
    const { prints } = rulesets[fight.opts.ruleset];
    const lanes = [...Array(fight.opts.lanes).keys()];
    const mustPlay = fight.mustPlay[side];
    if (mustPlay != null) return lanes.filter(lane => !fight.field[side][lane]).map(lane => ({ type: 'play', card: mustPlay, lane }));
    return [
        { type: 'draw', deck: 'main' },
        { type: 'draw', deck: 'side' },
        { type: 'bellRing' },
        ...lanes.map(lane => ({ type: 'hammer', lane } as const)),
        ...lanes.flatMap(lane => {
            const sigil = fight.field[side][lane]?.state.sigils.find(sigil => sigil.startsWith('activated'));
            return sigil ? [{ type: 'activate', lane, sigil } as const] : [];
        }),
        ...fight.hands[side].flatMap((card, idx) => prints[card.print].cost?.type === 'blood' ? [] : lanes
            .filter(lane => !fight.field[side][lane])
            .map(lane => ({ type: 'play', card: idx, lane } as const))),
    ];
}

async function isAccepted(host: FightHost, side: FightSide, move: PlayerMessage) {
    try {
        await handleMessage(createTick(clone(host), { adapter: shuffleDecks }), side, move);
        return true;
    } catch (err) {
        if (err instanceof FightError) return false;
        throw err;
    }
}

describe('getLegalMoves', () => {
    it('lists exactly what the engine accepts, in random games', async () => {
        const boards: FightHost[] = [];
        for (let i = 0; i < 40; i++) await playRandomGame(`legal-${i}`, { onMove: before => void boards.push(before) });

        const wrong: string[] = [];
        for (const host of boards) {
            const side = sideOf(host);
            const moves = getLegalMoves(host.fight, side);
            const listed = new Set(moves.map(move => JSON.stringify(move)));
            for (const move of moves)
                if (!await isAccepted(host, side, move)) wrong.push(`refused: ${JSON.stringify(move)}`);
            if (host.waitingFor) continue;
            for (const action of allActions(host, side)) {
                const move: PlayerMessage = { type: 'action', action };
                if (!listed.has(JSON.stringify(move)) && await isAccepted(host, side, move)) wrong.push(`missing: ${JSON.stringify(move)}`);
            }
        }
        expect(wrong).toEqual([]);
    }, 60_000);

    it('covers every activated sigil', () => {
        const usable = Object.entries(sigils).filter(([, def]) => def.preSettleRead?.activate || def.postSettle?.activate || def.preSettleWrite?.activate);
        expect(usable.length).toBeGreaterThan(0);
        for (const [id, def] of usable) expect(def.canActivate, id).toBeTypeOf('function');
    });

    it.each<[Sigil, Parameters<typeof scenario>[0], Parameters<typeof scenario>[0]]>([
        ['activatedStatsUp', { bones: { player: 3 } }, { bones: { player: 2 } }],
        ['activatedStatsUpEnergy', { energy: { player: 3 } }, { energy: { player: 2 } }],
        ['activatedEnergyToBones', { energy: { player: 1 } }, {}],
        ['activatedDiceRollEnergy', { energy: { player: 2 } }, {}],
        ['activatedDrawSkeleton', { bones: { player: 2 } }, { bones: { player: 1 } }],
        ['activatedSacrificeDraw', { field: { player: ['stoat', 'moxB'] } }, { field: { player: ['stoat', 'moxG'] } }],
        ['activatedDealDamage', { energy: { player: 1 }, field: { player: ['stoat'], opposing: ['stoat'] } }, { energy: { player: 1 } }],
    ])('offers %s only when it can be used', async (sigil, can, cannot) => {
        for (const [opts, usable] of [[can, true], [cannot, false]] as const) {
            const s = scenario({ field: { player: ['stoat'] }, ...opts });
            s.addSigils('player', 0, sigil);
            const move = { type: 'activate', lane: 0, sigil } as const;
            expect(ofType(s, 'activate')).toEqual(usable ? [move] : []);
            expect(await isAccepted(s.host, 'player', { type: 'action', action: move })).toBe(usable);
        }
    });

    it('lists each way to pay for a blood card, without wasted sacrifices', () => {
        const s = scenario({ hands: { player: ['grizzly'] }, field: { player: ['stoat', 'stoat', 'stoat'] } });
        const { cost } = rulesets.imfComp.prints.grizzly;
        const amount = cost?.type === 'blood' ? cost.amount : 0;
        const sacs = ofType(s, 'play').map(move => move.sacs);
        expect(amount).toBeGreaterThan(1);
        expect(sacs.length).toBeGreaterThan(0);
        for (const set of sacs) expect(set).toHaveLength(amount);
        expect(new Set(sacs.map(String)).size).toBe(sacs.length);
    });

    it('never sacrifices terrain, or only cards that stay on a full board', () => {
        for (const sigil of ['manyLives', 'frozen', 'dropRubyOnDeath'] as const) {
            const full = scenario({ hands: { player: ['stoat'] }, field: { player: ['stoat', 'dam', 'stoat', 'stoat'] } });
            full.addSigils('player', 0, sigil);
            expect(ofType(full, 'play').map(move => move.sacs)).toEqual([[2], [3]]);
        }
    });

    it('only lets you place the card you sacrificed for', async () => {
        const s = scenario({ hands: { player: ['squirrel', 'stoat'] }, field: { player: ['squirrel', null, 'squirrel', 'squirrel'] } });
        await s.act('player', ofType(s, 'play').find(move => move.sacs)!);
        expect(legal(s)).toEqual([0, 1].map(lane => ({ type: 'play', card: 1, lane })));
    });

    it('still lets you ring the bell when the freed space fills up again', async () => {
        const s = scenario({ hands: { player: ['stoat'] }, field: { player: ['stoat', 'dam', 'dam', 'dam'] } });
        await s.act('player', ofType(s, 'play')[0]);
        await s.run({ type: 'play', pos: ['player', 0], card: initCardFromPrint(rulesets.imfComp.prints, 'moxO') });
        expect(legal(s)).toEqual([{ type: 'bellRing' }]);
        await s.act('player', { type: 'bellRing' });
        expect(s.fight.turn.side).toBe('opposing');
    });

    it('offers each pile that has cards left', () => {
        const s = scenario({ phase: 'draw', decks: { player: { side: ['squirrel'] } } });
        expect(legal(s)).toEqual([{ type: 'draw', deck: 'side' }]);
    });

    it('stops offering the hammer once it is used', async () => {
        const s = scenario({ field: { player: ['stoat', 'stoat'] } });
        expect(ofType(s, 'hammer')).toHaveLength(2);
        await s.act('player', { type: 'hammer', lane: 0 });
        expect(ofType(s, 'hammer')).toHaveLength(0);
    });

    it('offers nothing on the other player\'s turn, or while they choose', async () => {
        const s = scenario({ hands: { opposing: ['squirrel'] }, field: { player: ['stoat'] } });
        s.addSigils('player', 0, 'sniper');
        expect(legal(s, 'opposing')).toEqual([]);
        await s.act('player', { type: 'bellRing' });
        expect(legal(s, 'opposing')).toEqual([]);
        expect(legal(s)).toEqual([0, 1, 2, 3].map(idx => ({ type: 'pick', idx })));
    });
});
