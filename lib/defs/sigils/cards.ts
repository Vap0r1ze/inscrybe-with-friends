import { ActionReq, ActionRes } from '../../engine/Actions';
import type { ReaderCardContext } from '../../engine/Effects';
import { ErrorType, FightError } from '../../engine/Errors';
import { getMoxes } from '../../engine/field';
import { lists } from '../../engine/utils';
import { entries } from '../../utils';
import type { PrintId } from '../prints';
import { SigilDef, defineSigil, isCombatDeath } from './define';

/** When played, puts a card (the sigil's `print` param) on each empty space next to it. */
function placeOnAdjacentSpaces(name: string) {
    return defineSigil({
        name,
        description: 'When this card is played, a(n) {0} is created on each adjacent empty space.',
        params: ['print'],
        runAs: 'played',
        postSettle: {
            play(event, [print]) {
                const [side, lane] = event.pos;
                for (const adjacent of [lane - 1, lane + 1]) {
                    if (adjacent < 0 || adjacent >= this.tick.fight.opts.lanes) continue;
                    const card = this.initCard(print);
                    card.state.maker = this.card.uid;
                    this.createEvent('play', { pos: [side, adjacent], card });
                }
            },
        },
    });
}

export function drawWhenDamaged(name: string, description: string): SigilDef<['print']> {
    function onDamage(this: ReaderCardContext, event: unknown, [print]: [string]): void {
        this.createEvent('draw', { side: this.side, card: this.initCard(print) });
    }
    return defineSigil({
        name,
        description,
        params: ['print'],
        runAs: 'attackee',
        preSettleRead: { attack: onDamage, shoot: onDamage },
    });
}

// Sigils that create cards on the board or in hand.
export const cardSigils = {
    antSpawner: defineSigil({
        name: 'Ant Spawner',
        description: 'When this card is played, a(n) {0} enters your hand.',
        params: ['print'],
        runAs: 'played',
        postSettle: {
            play(event, [print]) {
                this.createEvent('draw', {
                    side: this.side,
                    card: this.initCard(print),
                });
            },
        },
    }),
    beesWithin: drawWhenDamaged('Bees Within', 'When this card takes damage, a(n) {0} is created in your hand.'),
    bellist: placeOnAdjacentSpaces('Bellist'),
    damBuilder: placeOnAdjacentSpaces('Dam Builder'),
    bombSpewer: defineSigil({
        name: 'Bomb Spewer',
        description: 'When this card is played, all empty spaces are filled with a(n) {0}.',
        params: ['print'],
        runAs: 'played',
        postSettle: {
            play(event, [print]) {
                for (const [side, lanes] of entries(this.tick.fight.field)) {
                    for (let lane = 0; lane < lanes.length; lane++) {
                        if (lanes[lane]) continue;
                        this.createEvent('play', {
                            pos: [side, lane],
                            card: this.initCard(print),
                        });
                    }
                }
            },
        },
    }),
    drawCopy: defineSigil({
        name: 'Fecundity',
        description: 'When this card is played, a copy of it without Fecundity enters your hand.',
        runAs: 'played',
        postSettle: {
            play() {
                const card = this.copyCard(this.card);
                card.state.sigils = card.state.sigils.filter(sigil => sigil !== 'drawCopy');
                this.createEvent('draw', {
                    side: this.side,
                    card,
                });
            },
        },
    }),
    drawRabbit: defineSigil({
        name: 'Rabbit Hole',
        description: 'When this card is played, a Rabbit is created in your hand.',
        runAs: 'played',
        postSettle: {
            play() {
                this.createEvent('draw', {
                    side: this.side,
                    card: this.initCard('rabbit' satisfies PrintId),
                });
            },
        },
    }),
    drawNewHand: defineSigil({
        name: 'Handy',
        description: 'When a card bearing this sigil is played, discard your hand then draw a new hand of 4 cards.',
        runAs: 'played',
        postSettle: {
            play() {
                this.createEvent('discardHand', { side: this.side });
                for (let i = 0; i < 4; i++) {
                    this.createEvent('draw', {
                        side: this.side,
                        source: 'main',
                    });
                }
            },
        },
    }),
    hoarder: defineSigil({
        name: 'Hoarder',
        description: 'When this card is played, choose a card from your deck to be drawn immediately.',
        runAs: 'played',
        requests: {
            play: {
                callFor() {
                    if (this.tick.host.decks[this.side].main.length === 0) return null;

                    return [this.side, {
                        type: 'chooseDraw',
                        deck: 'main',
                        choices: this.tick.host.decks[this.side].main.slice().sort((a, b) => a - b),
                    }];
                },
                onResponse(event, res: ActionRes<'chooseDraw'>, req: ActionReq<'chooseDraw'>) {
                    if (!req.choices.includes(res.idx)) throw FightError.create(ErrorType.InvalidAction, 'Cannot draw card that is not in deck');
                    const side = event.pos[0];
                    this.createEvent('draw', {
                        side,
                        source: req.deck,
                        idx: res.idx,
                    });
                },
            },
        },
    }),
    looter: defineSigil({
        name: 'Looter',
        description: 'When this card deals damage directly, draw a card for each damage dealt.',
        runAs: 'played',
        postSettle: {
            attack(event) {
                if (!event.direct && this.getCard(event.to)) return;
                for (let i = 0; i < event.damage!; i++) {
                    this.createEvent('draw', {
                        side: this.side,
                        source: 'main',
                    });
                }
            },
        },
    }),
    gemsDraw: defineSigil({
        name: 'Mental Gemnastics',
        description: 'When this card is played, draw a card for each color of [mox|Gem] your cards provide.',
        runAs: 'played',
        postSettle: {
            play() {
                const [side] = this.fieldPos;
                for (let gems = getMoxes(this.tick.fight.field[side]); gems; gems &= gems - 1) {
                    this.createEvent('draw', {
                        side: this.side,
                        source: 'main',
                    });
                }
            },
        },
    }),
    unkillable: defineSigil({
        name: 'Unkillable',
        description: 'When this card perishes, a copy of it enters your hand.',
        runAs: 'played',
        preSettleRead: {
            perish(event) {
                // Double Death's second death doesn't give another copy
                if (event.cause === 'transient') return;
                this.createEvent('draw', {
                    side: this.side,
                    card: this.copyCard(this.card),
                });
            },
        },
    }),
    corpseEater: defineSigil({
        name: 'Corpse Eater',
        description: 'If a card that you own dies, except by sacrifice or hammer, this card is played from your hand on its space.',
        runAt: 'hand',
        runAs: 'global',
        postSettle: {
            perish(event) {
                if (!isCombatDeath(event.cause)) return;
                if (!this.tryMark('corpseEater')) return;
                const [side, idx] = this.handPos;
                if (side !== event.pos[0]) return;
                this.createEvent('play', {
                    pos: event.pos,
                    card: this.tick.fight.hands[side][idx],
                    fromHand: this.handPos,
                });
            },
        },
    }),
    evolve: defineSigil({
        name: 'Fledgling',
        description: 'A card bearing this sigil will grow into its evolution after 1 turn on the board.',
        evolutionLabel: 'Evolves into',
        runAt: 'field',
        postSettle: {
            phase(event) {
                if (event.phase !== 'pre-turn') return;
                const [side] = this.fieldPos;
                if (this.tick.fight.turn.side !== side) return;
                // TODO: Impl default evolution, maybe a self-buff using CardState['evolved']?
                if (!this.cardPrint.evolution) return;

                let extraSigils = lists.subtract(this.card.state.sigils, this.cardPrint.sigils ?? []);
                extraSigils = lists.subtract(extraSigils, ['evolve']);
                const card = this.initCard(this.cardPrint.evolution);
                card.state.sigils.push(...extraSigils);
                const damage = this.cardPrint.health - this.card.state.health;
                card.state.health -= damage;
                if (this.card.state.irradiated) card.state.irradiated = this.card.state.irradiated;

                this.createEvent('transform', {
                    pos: this.fieldPos,
                    card,
                });
            },
        },
    }),
};
