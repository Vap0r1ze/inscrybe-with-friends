import { z } from 'zod';
import type { BotSettings } from './search';

// Limits keep a turn well under a second or two, since bots share the site's processor time
export const zBotSettings = z.object({
    depth: z.number().int().min(1).max(10),
    width: z.number().int().min(1).max(12),
    guesses: z.number().int().min(1).max(6),
    reply: z.boolean(),
    temperature: z.number().min(0).max(5),
}) satisfies z.ZodType<BotSettings>;
