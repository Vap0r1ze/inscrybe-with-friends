import { z } from 'zod';
import { upperFirst } from 'lodash';
import { TRPCError } from '@trpc/server';
import { adminProcedure, router } from '.';
import { prisma } from '../db';
import { saveAvatar } from '../avatar';
import { shareDeck } from '../decks';
import { isUploadedAvatar } from '@/lib/avatars';
import { DECK_THEMES, DeckTheme, draftDeck, randomDeck } from '@/lib/bot/decks';
import { getDraftNoise } from '@/lib/bot/levels';
import { zBotSettings } from '@/lib/bot/settings';
import { RULESET_IDS, isRulesetId } from '@/lib/defs/prints';
import { MAX_DECKS } from '@/lib/engine/Deck';

// Discord's default avatars, so bots look like anyone else without a picture
const AVATARS = 6;

/** The first free name like "Blood 1" or "Blood Bone 1", since deck names are unique per owner. */
function nextDeckName(themes: DeckTheme[], taken: string[]) {
    const label = themes.map(upperFirst).join(' ');
    for (let i = 1; ; i++) {
        const name = `${label} ${i}`;
        if (!taken.includes(name)) return name;
    }
}

export const adminBotRouter = router({
    list: adminProcedure
        .query(async () => {
            const bots = await prisma.bot.findMany({
                include: { user: { select: { name: true, image: true, decks: { orderBy: { createdAt: 'asc' } } } } },
                orderBy: { user: { createdAt: 'asc' } },
            });
            return bots.map(({ userId, enabled, ruleset, settings, user }) => ({
                id: userId,
                name: user.name,
                image: user.image,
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
            /** A newly picked avatar. Left out, the bot keeps the one it has. */
            avatar: z.string().refine(isUploadedAvatar, 'That picture can\'t be used').optional(),
        }))
        .mutation(async ({ input: { id, name, avatar, ...bot } }) => {
            if (id) {
                // Goes through the bot, so this can never rename a person
                await prisma.bot.update({ where: { userId: id }, data: { ...bot, user: { update: { name } } } });
                if (avatar) await saveAvatar(id, avatar);
                return { id };
            }
            const count = await prisma.bot.count();
            const user = await prisma.user.create({
                data: {
                    name,
                    image: avatar ?? `https://cdn.discordapp.com/embed/avatars/${count % AVATARS}.png`,
                    bot: { create: bot },
                },
            });
            return { id: user.id };
        }),
    draftDeck: adminProcedure
        .input(z.object({
            id: z.string(),
            /** A deck with more than one mixes their cards. */
            themes: z.array(z.enum(DECK_THEMES)).min(1),
        }))
        .mutation(async ({ input }) => {
            const { id } = input;
            // Without repeats, and always in the same order
            const themes = DECK_THEMES.filter(theme => input.themes.includes(theme));
            const bot = await prisma.bot.findFirst({ where: { userId: id }, include: { user: { select: { decks: true } } } });
            if (!bot || !isRulesetId(bot.ruleset)) throw new TRPCError({ code: 'NOT_FOUND', message: 'This bot doesn\'t exist' });
            const { decks } = bot.user;
            if (decks.length >= MAX_DECKS) throw new TRPCError({ code: 'FORBIDDEN', message: `Bots can only have up to ${MAX_DECKS} decks` });

            const noise = getDraftNoise(bot.settings);
            const cards = noise == null
                ? randomDeck(bot.ruleset, themes, Math.random)
                : draftDeck(bot.ruleset, themes, noise, Math.random);
            const name = nextDeckName(themes, decks.map(deck => deck.name));
            await prisma.deck.create({ data: { name, ruleset: bot.ruleset, cards, ownerId: id } });
        }),
    shareDeck: adminProcedure
        .input(z.object({ deckId: z.string() }))
        .mutation(({ input }) => shareDeck({ id: input.deckId, owner: { bot: { isNot: null } } })),
    deleteDeck: adminProcedure
        .input(z.object({ deckId: z.string() }))
        .mutation(async ({ input }) => {
            const { count } = await prisma.deck.deleteMany({ where: { id: input.deckId, owner: { bot: { isNot: null } } } });
            if (!count) throw new TRPCError({ code: 'NOT_FOUND', message: 'This deck doesn\'t exist' });
        }),
});
