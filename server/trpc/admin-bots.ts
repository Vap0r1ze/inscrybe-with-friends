import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { TRPCError } from '@trpc/server';
import { adminProcedure, router } from '.';
import { prisma } from '../db';
import { saveAvatar } from '../avatar';
import { shareDeck } from '../decks';
import { isUploadedAvatar } from '@/lib/avatars';
import { DECK_THEMES, canMixThemes, draftDeck, randomDeck } from '@/lib/bot/decks';
import { getDraftNoise, getLevel } from '@/lib/bot/levels';
import { Mix, getMixName, parseMixPlan, planRedraft } from '@/lib/bot/mixes';
import type { BotSettings } from '@/lib/bot/search';
import { zBotSettings } from '@/lib/bot/settings';
import { RULESET_IDS, RulesetId, isRulesetId, rulesets } from '@/lib/defs/prints';
import { MAX_DECKS } from '@/lib/engine/Deck';
import { entries, upperFirst } from '@/lib/utils';

// Discord's default avatars, so bots look like anyone else without a picture
const AVATARS = 6;

/** The first free name like "Blood 1" or "Vanilla Blood Bone 1", since deck names are unique per owner. */
function nextDeckName(ruleset: RulesetId, themes: Mix, taken: string[]) {
    const label = ruleset === RULESET_IDS[0] ? getMixName(themes) : `${rulesets[ruleset].name} ${getMixName(themes)}`;
    for (let i = 1; ; i++) {
        const name = `${label} ${i}`;
        if (!taken.includes(name)) return name;
    }
}

/** The themes a deck was drafted with, going by its name. Empty for decks that weren't drafted. */
function getDeckThemes(name: string) {
    const words = name.split(' ');
    return DECK_THEMES.filter(theme => words.includes(upperFirst(theme)));
}

/** Picks cards the way a bot of this level drafts them. */
function draftCards({ settings }: { settings: BotSettings }, ruleset: RulesetId, themes: Mix) {
    const noise = getDraftNoise(settings);
    const cards = noise == null
        ? randomDeck(ruleset, themes, Math.random)
        : draftDeck(ruleset, themes, noise, Math.random);
    return { ruleset, cards };
}

export const adminBotRouter = router({
    list: adminProcedure
        .query(async () => {
            const bots = await prisma.bot.findMany({
                include: { user: { select: { name: true, image: true, decks: { orderBy: { createdAt: 'asc' } } } } },
                orderBy: { user: { createdAt: 'asc' } },
            });
            return bots.map(({ userId, enabled, settings, user }) => ({
                id: userId,
                name: user.name,
                image: user.image,
                enabled,
                settings,
                decks: user.decks.map(({ id, name, ruleset, cards }) => ({ id, name, ruleset, cards, themes: getDeckThemes(name) })),
            }));
        }),
    // Changes a bot, or adds one when there's no id. Bots are turned off instead of deleted, to keep their games
    save: adminProcedure
        .input(z.object({
            id: z.string().optional(),
            name: z.string().trim().min(1).max(32),
            enabled: z.boolean(),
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
                    // Bots play whatever ruleset they have decks for, but the column still needs a value
                    bot: { create: { ...bot, ruleset: RULESET_IDS[0] } },
                },
            });
            return { id: user.id };
        }),
    draftDeck: adminProcedure
        .input(z.object({
            id: z.string(),
            ruleset: z.enum(RULESET_IDS),
            /** A deck with more than one mixes their cards. */
            themes: z.array(z.enum(DECK_THEMES)).min(1),
        }))
        .mutation(async ({ input }) => {
            const { id, ruleset } = input;
            // Without repeats, and always in the same order
            const themes = DECK_THEMES.filter(theme => input.themes.includes(theme));
            if (!canMixThemes(ruleset, themes)) {
                const { name, deckRules } = rulesets[ruleset];
                throw new TRPCError({ code: 'BAD_REQUEST', message: `${name} decks can only mix ${deckRules.maxTemples} types` });
            }
            const bot = await prisma.bot.findFirst({ where: { userId: id }, include: { user: { select: { decks: true } } } });
            if (!bot) throw new TRPCError({ code: 'NOT_FOUND', message: 'This bot doesn\'t exist' });
            const { decks } = bot.user;
            if (decks.length >= MAX_DECKS) throw new TRPCError({ code: 'FORBIDDEN', message: `Bots can only have up to ${MAX_DECKS} decks` });

            const name = nextDeckName(ruleset, themes, decks.map(deck => deck.name));
            await prisma.deck.create({ data: { name, ...draftCards(bot, ruleset, themes), ownerId: id } });
        }),
    // Swaps a drafted deck's cards for new ones of the same themes, keeping its name and share code
    redraftDeck: adminProcedure
        .input(z.object({ deckId: z.string() }))
        .mutation(async ({ input }) => {
            const deck = await prisma.deck.findFirst({
                where: { id: input.deckId, owner: { bot: { isNot: null } } },
                include: { owner: { select: { bot: true } } },
            });
            if (!deck?.owner.bot) throw new TRPCError({ code: 'NOT_FOUND', message: 'This deck doesn\'t exist' });
            const { ruleset } = deck;
            if (!isRulesetId(ruleset)) throw new TRPCError({ code: 'NOT_FOUND', message: 'This deck\'s ruleset doesn\'t exist' });
            const themes = getDeckThemes(deck.name);
            if (!themes.length) throw new TRPCError({ code: 'BAD_REQUEST', message: 'This deck wasn\'t drafted' });
            await prisma.deck.update({ where: { id: deck.id }, data: { ...draftCards(deck.owner.bot, ruleset, themes), updatedAt: new Date() } });
        }),
    redraftAll: adminProcedure
        .input(z.object({ code: z.string().max(1000) }))
        .mutation(async ({ input }) => {
            const plan = parseMixPlan(input.code);
            if (!plan) throw new TRPCError({ code: 'BAD_REQUEST', message: 'This isn\'t a redraft code' });
            const bots = await prisma.bot.findMany({ include: { user: { select: { decks: { orderBy: { createdAt: 'asc' } } } } } });
            const updatedAt = new Date();
            const changes = bots.flatMap(bot => {
                const level = getLevel(bot.settings);
                if (!level) return [];
                const decks = bot.user.decks.map(deck => ({ ...deck, themes: getDeckThemes(deck.name) }));
                const names = decks.map(({ name }) => name);
                const added: Prisma.DeckCreateManyInput[] = [];
                const updates: Prisma.PrismaPromise<unknown>[] = [];
                for (const [ruleset, levels] of entries(plan)) {
                    const redraft = planRedraft(decks, ruleset, levels[level]);
                    updates.push(prisma.deck.deleteMany({ where: { id: { in: redraft.removed.map(({ id }) => id) }, ownerId: bot.userId } }));
                    for (const { id, themes } of redraft.redrafted)
                        updates.push(prisma.deck.update({ where: { id }, data: { ...draftCards(bot, ruleset, themes), updatedAt } }));
                    for (const themes of redraft.added) {
                        const name = nextDeckName(ruleset, themes, names);
                        names.push(name);
                        added.push({ name, ...draftCards(bot, ruleset, themes), ownerId: bot.userId, createdAt: new Date(updatedAt.getTime() + added.length) });
                    }
                }
                return [...updates, prisma.deck.createMany({ data: added })];
            });
            await prisma.$transaction(changes);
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
