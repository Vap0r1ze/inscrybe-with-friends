import { z } from 'zod';
import { TRPCError } from '@trpc/server';
import { adminProcedure, router } from '.';
import { prisma } from '../db';
import { DECK_THEMES, draftDeck, randomDeck } from '@/lib/bot/decks';
import { getDraftNoise } from '@/lib/bot/levels';
import { zBotSettings } from '@/lib/bot/settings';
import { RULESET_IDS, isRulesetId } from '@/lib/defs/prints';
import { MAX_DECKS } from '@/lib/engine/Deck';

// Discord's default avatars, so bots look like anyone else without a picture
const AVATARS = 6;

/** The first free name like "Blood 1", since deck names are unique per owner. */
function nextDeckName(theme: string, taken: string[]) {
    for (let i = 1; ; i++) {
        const name = `${theme[0].toUpperCase()}${theme.slice(1)} ${i}`;
        if (!taken.includes(name)) return name;
    }
}

export const adminBotRouter = router({
    list: adminProcedure
        .query(async () => {
            const bots = await prisma.bot.findMany({
                include: { user: { select: { name: true, decks: { orderBy: { createdAt: 'asc' } } } } },
                orderBy: { user: { createdAt: 'asc' } },
            });
            return bots.map(({ userId, enabled, ruleset, settings, user }) => ({
                id: userId,
                name: user.name,
                enabled,
                ruleset,
                settings,
                decks: user.decks.map(({ id, name, cards }) => ({ id, name, cards })),
            }));
        }),
    // Changes a bot, or adds one when there's no id. Bots are turned off instead of deleted, to keep their games
    save: adminProcedure
        .input(z.object({
            id: z.string().optional(),
            name: z.string().trim().min(1).max(32),
            enabled: z.boolean(),
            ruleset: z.enum(RULESET_IDS),
            settings: zBotSettings,
        }))
        .mutation(async ({ input: { id, name, ...bot } }) => {
            if (id) {
                // Goes through the bot, so this can never rename a person
                await prisma.bot.update({ where: { userId: id }, data: { ...bot, user: { update: { name } } } });
                return { id };
            }
            const count = await prisma.bot.count();
            const user = await prisma.user.create({
                data: {
                    name,
                    image: `https://cdn.discordapp.com/embed/avatars/${count % AVATARS}.png`,
                    bot: { create: bot },
                },
            });
            return { id: user.id };
        }),
    draftDeck: adminProcedure
        .input(z.object({
            id: z.string(),
            theme: z.enum(DECK_THEMES),
        }))
        .mutation(async ({ input: { id, theme } }) => {
            const bot = await prisma.bot.findFirst({ where: { userId: id }, include: { user: { select: { decks: true } } } });
            if (!bot || !isRulesetId(bot.ruleset)) throw new TRPCError({ code: 'NOT_FOUND', message: 'This bot doesn\'t exist' });
            const { decks } = bot.user;
            if (decks.length >= MAX_DECKS) throw new TRPCError({ code: 'FORBIDDEN', message: `Bots can only have up to ${MAX_DECKS} decks` });

            const noise = getDraftNoise(bot.settings);
            const cards = noise == null
                ? randomDeck(bot.ruleset, theme, Math.random)
                : draftDeck(bot.ruleset, theme, noise, Math.random);
            const name = nextDeckName(theme, decks.map(deck => deck.name));
            await prisma.deck.create({ data: { name, ruleset: bot.ruleset, cards, ownerId: id } });
        }),
    deleteDeck: adminProcedure
        .input(z.object({ deckId: z.string() }))
        .mutation(async ({ input }) => {
            const { count } = await prisma.deck.deleteMany({ where: { id: input.deckId, owner: { bot: { isNot: null } } } });
            if (!count) throw new TRPCError({ code: 'NOT_FOUND', message: 'This deck doesn\'t exist' });
        }),
});
