// Adds a bot to the database, or resets it to these settings and deck if it's already there:
//   DATABASE_URL=... pnpm bots:add [name] [level]
import { PrismaClient } from '@prisma/client';
import { STARTER_DECK } from '../lib/bot/decks';
import { BOT_LEVELS, isBotLevel } from '../lib/bot/levels';

const [name = 'Bot', level = 'normal'] = process.argv.slice(2);
if (!isBotLevel(level)) throw new Error(`Unknown level "${level}". Pick from: ${Object.keys(BOT_LEVELS).join(', ')}`);

const prisma = new PrismaClient();
try {
    const settings = BOT_LEVELS[level];
    const deck = { name: 'Starter', ruleset: 'imfComp', cards: STARTER_DECK };
    // Only ever match bots, since a person can have the same name
    const existing = await prisma.bot.findFirst({ where: { user: { name } } });
    if (existing) {
        const { userId } = existing;
        await prisma.bot.update({ where: { userId }, data: { settings, ruleset: deck.ruleset } });
        await prisma.deck.upsert({
            where: { ownerId_name: { ownerId: userId, name: deck.name } },
            create: { ...deck, ownerId: userId },
            update: { ruleset: deck.ruleset, cards: deck.cards },
        });
        console.log(`Updated ${name} (${userId}), ${level}`);
    } else {
        const { id } = await prisma.user.create({
            data: {
                name,
                // The same default avatar as a Discord user who hasn't picked one
                image: 'https://cdn.discordapp.com/embed/avatars/0.png',
                bot: { create: { ruleset: deck.ruleset, settings } },
                decks: { create: deck },
            },
        });
        console.log(`Added ${name} (${id}), ${level}`);
    }
} finally {
    await prisma.$disconnect();
}
