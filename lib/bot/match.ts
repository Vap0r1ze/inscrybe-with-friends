import randGen from 'seed-random';
import type { RulesetId } from '../defs/prints';
import { DeckCards } from '../engine/Deck';
import { FIGHT_SIDES, FightSide, createFight } from '../engine/Fight';
import { FightHost, createFightHost, createTick } from '../engine/Host';
import { PlayerMessage } from '../engine/Actions';
import { shuffleDecks } from '../engine/random';
import { handleMessage, startGame } from '../engine/Tick';
import { oppositeSide } from '../engine/utils';
import { defaultFightOptions } from '../online/z';
import { Rand } from './guess';
import { getLoser } from './score';
import { getMover } from './search';
import { SeatView, getSeatView } from './view';

/** Decides one move from what its seat can see. */
export type Player = <Side extends FightSide>(view: SeatView<Side>, rand: Rand) => Promise<PlayerMessage>;

export interface MatchResult {
    /** null when the game hit the move limit. */
    winner: FightSide | null;
    moves: number;
    host: FightHost;
}

const MAX_MOVES = 500;

/** Plays a whole game between two bots. The same seed, decks and players always give the same game. */
export async function playMatch(
    decks: Record<FightSide, DeckCards>,
    players: Record<FightSide, Player>,
    seed: string,
    ruleset?: RulesetId,
): Promise<MatchResult> {
    const host = createFightHost(createFight(defaultFightOptions(ruleset), FIGHT_SIDES, decks), seed);
    const tick = createTick(host, { adapter: shuffleDecks });
    const rand = randGen(`${seed}:players`);
    await startGame(tick);

    let moves = 0;
    while (!getLoser(host.fight) && moves < MAX_MOVES) {
        const side = getMover(host);
        await handleMessage(tick, side, await players[side](getSeatView(host, side), rand));
        moves++;
    }
    const loser = getLoser(host.fight);
    return { winner: loser && oppositeSide(loser), moves, host };
}
