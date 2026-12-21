import { NextAuthConfig } from 'next-auth';
import { adapter } from './adapter';
import { getDiscordImage, provider } from './provider';
import { DiscordProfile } from './types';
import { saveAvatar } from '@/server/avatar';

export const authConfig: NextAuthConfig = {
    providers: [
        provider({
            clientId: process.env.DISCORD_CLIENT_ID,
            clientSecret: process.env.DISCORD_CLIENT_SECRET,
        }),
    ],
    adapter,
    callbacks: {
        signIn: async ({ account, profile }) => {
            if (account?.provider === 'discord' && !profile?.verified) {
                return '/auth/error?error=not_verified';
            }
            return true;
        },
        session({ session, user }: any) {
            if (session.user) {
                session.user.id = user.id;
            }
            return session;
        },
    },
    events: {
        // Auth.js only saves the profile when the account is created, so keep the avatar current here
        signIn: async ({ user, account, profile }) => {
            if (account?.provider !== 'discord' || !profile || !user.id) return;
            await saveAvatar(user.id, getDiscordImage(profile as unknown as DiscordProfile));
        },
    },
    pages: {
        signIn: '/auth/signin',
        error: '/auth/internal-error',
        signOut: '/auth/signout',
    },
};
