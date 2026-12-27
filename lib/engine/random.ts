import { seedRandom } from '../seedRandom';
import type { FightAdapter, FightHost } from './Host';
import { shuffle } from '../utils';

/** The next roll of a game's dice, from 0 up to 1. A seeded game always rolls the same numbers in the same order. */
export function rollRandom(host: FightHost): number {
    // Games saved before seeds existed
    if (host.seed == null) return Math.random();
    const roll = host.rolls ?? 0;
    host.rolls = roll + 1;
    return seedRandom(`${host.seed}:roll:${roll}`)();
}

/** Shuffles each pile by the game's seed. Piles don't share rolls, so one's size can't change another's order. */
export const shuffleDecks: FightAdapter = {
    async initDeck(side, deckType) {
        const { seed } = this.host;
        const idxs = this.fight.decks[side][deckType].map((_, i) => i);
        return shuffle(idxs, seed == null ? undefined : `${seed}:${side}:${deckType}`);
    },
};
