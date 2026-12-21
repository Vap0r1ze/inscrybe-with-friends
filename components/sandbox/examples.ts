import { Event } from '@/lib/engine/Events';
import { FieldPos } from '@/lib/engine/Card';
import { translateFight } from '@/lib/engine/Fight';
import { translatePacket } from '@/lib/engine/Tick';
import { Sigil } from '@/lib/defs/sigils';
import { clone } from '@/lib/utils';
import { playRandomGame } from '@/tests/random-games';
import { eventPresentation } from '@/hooks/eventPresentation';
import type { Reel } from './reels';

export type ExampleQuery = { kind: 'event', type: Event['type'] } | { kind: 'sigil', sigil: Sigil };

/** Field positions an event acts on. */
function eventPositions(event: Event): FieldPos[] {
    const out: FieldPos[] = [];
    if ('pos' in event && event.pos[0] !== 'field' && event.pos[0] !== 'hand') out.push(event.pos as FieldPos);
    if ('pos' in event && event.pos[0] === 'field') out.push(event.pos[1] as FieldPos);
    if ('from' in event) out.push(event.from);
    if ('to' in event) out.push(event.to);
    return out;
}

/**
 * Plays seeded random games until a move produces what the query asks for, and returns that move as a reel:
 * the board just before it, seen by the player who made it, and the events it settled.
 * `skip` passes over that many earlier matches, for "next example".
 */
export async function findExample(query: ExampleQuery, skip = 0, maxGames = 150): Promise<Reel | null> {
    let found: Reel | null = null;
    let matches = 0;
    for (let game = 0; game < maxGames && !found; game++) {
        const seed = `game-${game}`;
        let moveNo = 0;
        await playRandomGame(seed, {
            onMove(before, move, packet) {
                moveNo++;
                const settled = packet.settled;
                const hit = query.kind === 'event'
                    ? settled.some(event => event.type === query.type)
                    : settled.some(event => !eventPresentation[event.type].quiet && eventPositions(event).some(([side, lane]) => {
                        const card = before.fight.field[side]?.[lane];
                        return card?.state.sigils.includes(query.sigil)
                            || (event.type === 'play' && event.card.state.sigils.includes(query.sigil));
                    }));
                if (!hit || matches++ < skip) return false;

                const what = 'action' in move ? move.action.type : `answer ${move.res.type}`;
                found = {
                    id: `example-${seed}-${moveNo}`,
                    name: query.kind === 'event' ? `${query.type} example` : `${query.sigil} example`,
                    source: `Random game ${seed}, move ${moveNo}: ${move.side} ${what}`,
                    start: clone(translateFight(clone(before.fight), move.side, before.decks)),
                    events: translatePacket(clone(packet), move.side).settled,
                };
                return true;
            },
        });
    }
    return found;
}
