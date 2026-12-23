export interface DiscordProfile {
    id: string
    username: string
    display_name: string
    discriminator: string
    avatar: string | null
    verified: boolean
}
