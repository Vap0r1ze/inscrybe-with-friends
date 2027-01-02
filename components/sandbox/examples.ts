import { RULESET_IDS } from '@/lib/defs/prints';
import { eventPresentation } from '@/hooks/eventPresentation';
import { Event, PerishCause } from '@/lib/engine/Events';
import { translateFight } from '@/lib/engine/Fight';
import { translatePacket } from '@/lib/engine/Tick';
import { clone } from '@/lib/utils';
import { playRandomGame } from '@/tests/random-games';
import type { Reel } from './reels';

const NO_EXAMPLES: Event['type'][] = ['points', 'returnCard'];
const PERISH_CAUSES: PerishCause[] = ['attack', 'sac', 'hammer', 'death-touch', 'transient'];

/** Events with an animation of their own. Random games don't cause the ones in NO_EXAMPLES yet, so they are left out. */
const ANIMATED_EVENTS = (Object.keys(eventPresentation) as Event['type'][])
    .filter(type => !NO_EXAMPLES.includes(type))
    .filter(type => {
        const { shownBy, quiet, duration } = eventPresentation[type];
        return shownBy != null && duration > 0 && !(quiet && (shownBy === 'counters' || shownBy === 'prompt'));
    })
    .sort();

const VERSIONS: Record<string, (event: Event) => boolean> = {
    'loseSigil:armored': event => event.type === 'loseSigil' && event.sigil === 'armored',
    'loseSigil:other': event => event.type === 'loseSigil' && event.sigil !== 'armored',
    'move:slide': event => event.type === 'move' && !event.failed && !event.swap,
    'move:swap': event => event.type === 'move' && !event.failed && !!event.swap,
    'move:blocked': event => event.type === 'move' && !!event.failed,
    ...Object.fromEntries(PERISH_CAUSES.map(cause => [
        `perish:${cause}`, (event: Event) => event.type === 'perish' && event.cause === cause,
    ])),
};

export const EXAMPLES: string[] = ANIMATED_EVENTS.flatMap(type => [
    type, ...Object.keys(VERSIONS).filter(name => name.startsWith(`${type}:`)),
]);

export const isExampleOf = (name: string, event: Event) => VERSIONS[name]?.(event) ?? event.type === name;

/**
 * Plays seeded random games until a move produces an event matching this entry of EXAMPLES, and returns that move as a reel:
 * the board just before it, seen by the player who made it, and the events it settled.
 * `skip` passes over that many earlier matches, for "next example".
 */
export async function findExample(name: string, skip = 0, maxGames = 150): Promise<Reel | null> {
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
                    if (!packet.settled.some(event => isExampleOf(name, event))) return false;
                    if (matches++ < skip) return false;

                    const what = 'action' in move ? move.action.type : `answer ${move.res.type}`;
                    found = {
                        id: `example-${ruleset}-${seed}-${moveNo}`,
                        name: `${name} example`,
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
