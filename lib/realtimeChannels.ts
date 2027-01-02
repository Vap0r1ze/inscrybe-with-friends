export const TAB_CHANNEL_PREFIX = 'tab-';

export const GAME_LISTS = 'games';
export const viewingPrefix = (userId: string) => `private-viewing@${userId}@`;

export function getViewedPage(path: string): string | null {
    const [pathname] = path.split(/[?#]/);
    if (pathname === '/play' || pathname === '/play/games') return GAME_LISTS;
    const [, section, id] = pathname.match(/^\/play\/(game|vs)\/([\w-]+)$/) ?? [];
    return section === 'vs' ? id.toUpperCase() : id ?? null;
}
