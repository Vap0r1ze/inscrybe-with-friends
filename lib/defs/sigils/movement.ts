import type { Card } from '../../engine/Card';
import { ReaderCardContext } from '../../engine/Effects';
import { cardCanPush } from '../../engine/utils';
import { SigilDef, defineSigil, isOwnerTurnEnd } from './define';

/** Moves the card one space in its direction, turning around if that space is taken or off the board. */
function strafe(ctx: ReaderCardContext) {
    const [side, lane] = ctx.fieldPos;
    let toLane = lane + (ctx.card.state.backward ? -1 : 1);
    let turnAround = false;
    if (ctx.getCard([side, toLane]) || toLane < 0 || toLane >= ctx.tick.fight.opts.lanes) {
        turnAround = true;
        toLane = lane + (!ctx.card.state.backward ? -1 : 1);
    }
    ctx.createEvent('move', { from: ctx.fieldPos, to: [side, toLane], turnAround });
}

/** Moves the card, and plays another in the space it moved out of. */
function strafeLeaving(ctx: ReaderCardContext, card: Card) {
    strafe(ctx);
    // Settles after the move, so the space is empty by then (unless the move failed).
    ctx.createEvent('play', { pos: ctx.fieldPos, card });
}

export function strafeShedding(name: string, description: string): SigilDef<['print']> {
    return defineSigil({
        name,
        description,
        params: ['print'],
        runAt: 'field',
        postSettle: {
            phase(event, [print]) {
                if (isOwnerTurnEnd(this, event)) strafeLeaving(this, this.initCard(print));
            },
        },
    });
}

// Sigils that move cards at the end of their owner's turn.
export const movementSigils = {
    strafe: defineSigil({
        name: 'Strafe',
        description: 'At the end of the owner\'s turn, this card moves in the sigil\'s direction.',
        runAt: 'field',
        postSettle: {
            phase(event) {
                if (isOwnerTurnEnd(this, event)) strafe(this);
            },
        },
    }),
    strafePush: defineSigil({
        name: 'Hefty',
        description: 'At the end of the owner\'s turn, this and adjacent cards move in the sigil\'s direction.',
        runAt: 'field',
        postSettle: {
            phase(event) {
                if (!isOwnerTurnEnd(this, event)) return;
                const [side, lane] = this.fieldPos;
                let dx = this.card.state.backward ? -1 : 1;
                const canPush = cardCanPush(lane, dx, this.tick.fight.field[side]);
                if (!canPush) dx = -dx;
                this.createEvent('push', { from: this.fieldPos, dx, turnAround: !canPush });
            },
        },
    }),
    skeletonStrafe: defineSigil({
        name: 'Skeleton Crew',
        description: 'At the end of the owner\'s turn, this card moves in the sigil\'s direction and plays a {1}/{2} {0} in the space behind it.',
        // The card it leaves, then that card's power and health
        params: ['print', 'number', 'number'],
        runAt: 'field',
        postSettle: {
            phase(event, [print, power, health]) {
                if (!isOwnerTurnEnd(this, event)) return;
                const card = this.initCard(print);
                const { state } = card;
                // Growth tells the card what its full health is
                state.growth = [health - state.health, typeof state.power === 'number' ? power - state.power : 0];
                state.power = power;
                state.health = health;
                strafeLeaving(this, card);
            },
        },
    }),
    squirrelStrafe: strafeShedding('Squirrel Shedder', 'At the end of the owner\'s turn, this card moves in the sigil\'s direction and plays a(n) {0} in the space behind it.'),
};
