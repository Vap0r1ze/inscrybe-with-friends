import { RULESET_IDS } from '@/lib/defs/prints';
import { eventPresentation } from '@/hooks/eventPresentation';
import { Event } from '@/lib/engine/Events';
import { translateFight } from '@/lib/engine/Fight';
import { translatePacket } from '@/lib/engine/Tick';
import { clone } from '@/lib/utils';
import { playRandomGame } from '@/tests/random-games';
import type { Reel } from './reels';

const NO_EXAMPLES: Event['type'][] = ['points', 'loseSigil', 'returnCard'];

/** Events with an animation of their own. Random games don't cause the ones in NO_EXAMPLES yet, so they are left out. */
export const ANIMATED_EVENTS = (Object.keys(eventPresentation) as Event['type'][])
    .filter(type => !NO_EXAMPLES.includes(type))
    .filter(type => eventPresentation[type].shownBy != null && !eventPresentation[type].quiet && eventPresentation[type].duration > 0)
    .sort();

/**
 * Plays seeded random games until a move produces an event of this type, and returns that move as a reel:
 * the board just before it, seen by the player who made it, and the events it settled.
 * `skip` passes over that many earlier matches, for "next example".
 */
export async function findExample(type: Event['type'], skip = 0, maxGames = 150): Promise<Reel | null> {
    let found: Reel | null = null;
    let matches = 0;
    for (let game = 0; game < maxGames; game++) {
        for (const ruleset of RULESET_IDS) {
            if (found) return found;
            const seed = `game-${game}`;
            let moveNo = 0;
            await playRandomGame(seed, {
                ruleset,
                onMove(before, move, packet) {
                    moveNo++;
                    if (!packet.settled.some(event => event.type === type)) return false;
                    if (matches++ < skip) return false;

                    const what = 'action' in move ? move.action.type : `answer ${move.res.type}`;
                    found = {
                        id: `example-${ruleset}-${seed}-${moveNo}`,
                        name: `${type} example`,
                        source: `Random game ${seed}, move ${moveNo}: ${move.side} ${what}`,
                        start: clone(translateFight(clone(before.fight), move.side, before.decks)),
                        events: translatePacket(clone(packet), move.side).settled,
                    };
                    return true;
                },
            });
        }
    }
    return found;
}
