import type { Game, GamePlayer } from '@prisma/client';
import type { GameBot } from './kv';
import { GameEnding, LogContext, Seat, logger } from './logger';
import type { GameDeck } from './games';
import type { FightHost } from '@/lib/engine/Host';
import type { Event } from '@/lib/engine/Events';
import { FightError, INTERNAL_ERRORS } from '@/lib/engine/Errors';
import { FightSide } from '@/lib/engine/Fight';
import type { FightPacket } from '@/lib/engine/Tick';
import type { PlayerMessage } from '@/lib/engine/Actions';
import type { DeckCards } from '@/lib/engine/Deck';
import type { RulesetId } from '@/lib/defs/prints';
import { getLevelName } from '@/lib/bot/levels';
import { minutesSince } from '@/lib/utils';

// Every game starts with the 'player' side's turn
const FIRST_SIDE: FightSide = 'player';
const SECOND_SIDE: FightSide = 'opposing';

type Bot = GameBot | null | undefined;

const seatOf = (side: FightSide, bot: Bot): Seat => bot?.side === side ? 'bot' : 'player';

/** Logs the cards that were drawn and played in a packet. `host` is the game after it. */
export function logCards(
    gameId: string,
    host: FightHost,
    packet: FightPacket,
    sides: Record<FightSide, string>,
    bot: Bot,
    opening = false,
) {
    const whose = (side: FightSide) => ({ gameId, userId: sides[side], by: seatOf(side, bot) });
    for (const event of packet.settled) {
        if (event.type === 'play' && event.fromHand) {
            const card = event.card.print;
            logger.event('card.played', `Played ${card}`, { ...whose(event.fromHand[0]), card });
        } else if (event.type === 'draw' && event.starvation) {
            const count = host.fight.players[event.side].starvations ?? 0;
            logger.event('starvation.dealt', `Dealt Starvation ${count}`, { ...whose(event.side), count });
        } else if (event.type === 'draw' && event.source && event.card) {
            const card = event.card.print;
            logger.event('card.drawn', `Drew ${card}`, { ...whose(event.side), card, pile: event.source, opening });
        }
    }
}

export function logGameStarted({ gameId, ctx, sides, names, decks, cards, ruleset, settings, bot }: {
    gameId: string;
    ctx: LogContext;
    sides: Record<FightSide, string>;
    names: Partial<Record<string, string>>;
    decks: Record<FightSide, GameDeck>;
    cards: Record<FightSide, DeckCards>;
    ruleset: RulesetId;
    settings: string[];
    bot?: GameBot;
}) {
    logger.event('game.started', 'Game started', {
        ...ctx,
        gameId,
        ruleset,
        settings,
        against: bot ? 'bot' : 'player',
        ...(bot && { botId: sides[bot.side], botLevel: getLevelName(bot.settings) }),
        firstId: sides[FIRST_SIDE],
        firstName: names[FIRST_SIDE],
        firstDeckId: decks[FIRST_SIDE].id,
        firstCards: cards[FIRST_SIDE].main,
        firstSideCards: cards[FIRST_SIDE].side,
        secondId: sides[SECOND_SIDE],
        secondName: names[SECOND_SIDE],
        secondDeckId: decks[SECOND_SIDE].id,
        secondCards: cards[SECOND_SIDE].main,
        secondSideCards: cards[SECOND_SIDE].side,
    });
}

export function logMove(gameId: string, userId: string, side: FightSide, bot: Bot, message: PlayerMessage) {
    logger.event('game.move', `Handling game message: ${JSON.stringify(message)}`, { gameId, userId, by: seatOf(side, bot) });
}

export function logRejectedMove(gameId: string, userId: string, side: FightSide, bot: Bot, err: unknown) {
    // Anything but a broken rule is a bug in the game
    const isRule = err instanceof FightError && !INTERNAL_ERRORS.includes(err.type);
    const reason = err instanceof Error ? err.message : String(err);
    logger.event('move.rejected', `Move rejected: ${reason}`, { gameId, userId, by: seatOf(side, bot), reason }, isRule ? 'info' : 'error');
}

export function logGameEnded({ game, packets, host, bot, ending, message }: {
    game: Pick<Game, 'id' | 'createdAt' | 'winnerId'> & { players: Pick<GamePlayer, 'side' | 'userId'>[] };
    packets: { settled: Event[] }[];
    host: FightHost | null;
    bot: Bot;
    ending: GameEnding;
    message: string;
}) {
    const { winnerId } = game;
    const idOf = (side: FightSide) => game.players.find(player => player.side === side)?.userId;
    const firstId = idOf(FIRST_SIDE);
    const botId = bot ? idOf(bot.side) : undefined;
    const livesLeft = (side: FightSide) => host ? Math.max(0, host.fight.opts.lives - host.fight.players[side].deaths) : undefined;
    logger.event('game.ended', message, {
        gameId: game.id,
        ending,
        against: bot ? 'bot' : 'player',
        ...(bot && { botId, botLevel: getLevelName(bot.settings) }),
        ...(winnerId && { winnerId, wonBy: winnerId === botId ? 'bot' : 'player' }),
        moves: packets.length - 1, // the opening is a packet too
        turns: packets.flatMap(({ settled }) => settled).filter(event => event.type === 'phase' && event.phase === 'pre-turn').length,
        minutes: minutesSince(+game.createdAt),
        firstId,
        ...(winnerId && { firstWon: winnerId === firstId }),
        firstLives: livesLeft(FIRST_SIDE),
        secondLives: livesLeft(SECOND_SIDE),
    });
}
