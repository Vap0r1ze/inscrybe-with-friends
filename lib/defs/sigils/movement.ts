import { Event } from '../../engine/Events';
import { ReaderCardContext } from '../../engine/Effects';
import { cardCanPush } from '../../engine/utils';
import { defineSigil } from './define';

/** True at the end of the turn of the card's owner, after attacks. */
function isOwnerTurnEnd(ctx: ReaderCardContext, event: Readonly<Event<'phase'>>) {
    return event.phase === 'post-attack' && ctx.tick.fight.turn.side === ctx.side;
}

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

/** Strafe that leaves a card (the sigil's `print` param) in the space it moved out of. */
function strafeLeavingCard(name: string) {
    return defineSigil({
        name,
        description: 'At the end of the owner\'s turn, this card moves in the sigil\'s direction and plays a(n) {0} in the space behind it.',
        params: ['print'],
        runAt: 'field',
        postSettle: {
            phase(event, [print]) {
                if (!isOwnerTurnEnd(this, event)) return;
                strafe(this);
                // Settles after the move, so the space is empty by then (unless the move failed).
                this.createEvent('play', { pos: this.fieldPos, card: this.initCard(print) });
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
    skeletonStrafe: strafeLeavingCard('Skeleton Crew'),
    squirrelStrafe: strafeLeavingCard('Squirrel Shedder'),
};
