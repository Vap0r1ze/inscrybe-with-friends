import { NextAuthConfig } from 'next-auth';
import { adapter } from './adapter';
import { getDiscordImage, googleProvider, provider } from './provider';
import { DiscordProfile } from './types';
import { saveAvatar } from '@/server/avatar';
import { logger } from '@/server/logger';

const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = process.env;

export const authConfig: NextAuthConfig = {
    providers: [
        provider({
            clientId: process.env.DISCORD_CLIENT_ID,
            clientSecret: process.env.DISCORD_CLIENT_SECRET,
        }),
        ...GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET
            ? [googleProvider({ clientId: GOOGLE_CLIENT_ID, clientSecret: GOOGLE_CLIENT_SECRET })]
            : [],
    ],
    adapter,
    callbacks: {
        signIn: async ({ account, profile }) => {
            if (account?.provider === 'discord' && !profile?.verified) {
                return '/auth/error?error=not_verified';
            }
            return true;
        },
        // Auth.js passes the stored session here, sessionToken included. Return only
        // what the client needs, so the token never reaches the browser.
        session({ session, user }: any) {
            return {
                user: { id: user.id, name: user.name, image: user.image },
                expires: session.expires,
            };
        },
    },
    events: {
        signIn: async ({ user, account, profile }) => {
            if (!user.id) return;
            logger.event('user.signedIn', 'User signed in', { userId: user.id });
            logger.flush();
            // Auth.js only saves the profile when the account is created, so keep the avatar current here
            if (account?.provider !== 'discord' || !profile) return;
            await saveAvatar(user.id, getDiscordImage(profile as unknown as DiscordProfile));
        },
    },
    pages: {
        signIn: '/auth/signin',
        error: '/auth/internal-error',
        signOut: '/auth/signout',
    },
};
