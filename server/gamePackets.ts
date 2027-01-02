import { TRPCError } from '@trpc/server';
import { Prisma } from '@prisma/client';
import { prisma } from './db';
import { logger } from './logger';
import { triggerFightPacket, triggerSpectatorPacket } from './pusher';
import type { FightHost } from '@/lib/engine/Host';
import { FIGHT_SIDES, FightSide } from '@/lib/engine/Fight';
import { FightPacket, translatePacket } from '@/lib/engine/Tick';
import type { GameStart } from '@/lib/engine/replay';

// Watchers see the board from the 'player' side, with both hands hidden
export const SPECTATOR_SIDE: FightSide = 'player';

/** The number of the game's last packet. */
export const countUpdates = async (gameId: string, host: FightHost) => host.updates ?? await prisma.gamePacket.count({ where: { gameId } });

/** `start` is saved with the opening packet, for replays. */
export async function savePacket(gameId: string, packet: FightPacket, start?: GameStart) {
    // TODO: prevent by chunking packets
    if (JSON.stringify(packet).length > 10_000)
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'Packet is too large' });

    await prisma.gamePacket.create({
        data: {
            gameId,
            packet: { ...packet, ...(start && { start }) } as unknown as Prisma.JsonObject,
        },
    });
}

export async function sendPacket(gameId: string, n: number, packet: FightPacket, sides: Record<FightSide, string>, mover: FightSide) {
    // Wait for these, or the next move's packets could overtake them
    const sent = await Promise.allSettled([
        ...FIGHT_SIDES.map(side => triggerFightPacket(sides[side], gameId, n, translatePacket(packet, side), side === mover)),
        triggerSpectatorPacket(gameId, n, translatePacket(packet, SPECTATOR_SIDE, true, true)),
    ]);
    for (const result of sent) if (result.status === 'rejected') logger.error(`Couldn't send a move: ${result.reason}`, { gameId });
}
