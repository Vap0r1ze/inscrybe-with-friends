import { RULESET_IDS } from '@/lib/defs/prints';
import { eventPresentation } from '@/hooks/eventPresentation';
import { Event } from '@/lib/engine/Events';
import { translateFight } from '@/lib/engine/Fight';
import { translatePacket } from '@/lib/engine/Tick';
import { clone } from '@/lib/utils';
import { playRandomGame } from '@/tests/random-games';
import type { Reel } from './reels';

/** Events with an animation of their own. Nothing in the engine emits `points` yet, so it has no examples. */
export const ANIMATED_EVENTS = (Object.keys(eventPresentation) as Event['type'][])
    .filter(type => type !== 'points')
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
    for (const ruleset of RULESET_IDS) {
        for (let game = 0; game < maxGames && !found; game++) {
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
