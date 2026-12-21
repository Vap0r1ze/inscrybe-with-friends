import { OAuthConfig, OAuthUserConfig } from 'next-auth/providers';
import { DiscordProfile } from './types';

export function getDiscordImage(profile: Pick<DiscordProfile, 'id' | 'avatar' | 'discriminator'>) {
    if (profile.avatar) {
        return `https://cdn.discordapp.com/avatars/${profile.id}/${profile.avatar}.${profile.avatar.startsWith('a_') ? 'gif' : 'png'}`;
    }
    // Users on the new usernames have discriminator 0, and their default comes from their id
    const index = profile.discriminator === '0' || !profile.discriminator
        ? Number((BigInt(profile.id) >> BigInt(22)) % BigInt(6))
        : parseInt(profile.discriminator) % 5;
    return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
};

export function provider<P extends DiscordProfile>(
    options: OAuthUserConfig<P>
): OAuthConfig<P> {
    return {
        id: 'discord',
        name: 'Discord',
        type: 'oauth',
        authorization: 'https://discord.com/api/oauth2/authorize?scope=email+identify',
        token: 'https://discord.com/api/oauth2/token',
        userinfo: 'https://discord.com/api/users/@me',
        issuer: 'https://discord.com',
        profile(profile) {
            return {
                id: profile.id,
                name: profile.username,
                image: getDiscordImage(profile),
            };
        },
        options,
    };
}
