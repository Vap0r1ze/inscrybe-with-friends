export const DELETED_PLAYER_NAME = 'Deleted player';
const PREFIX = 'deleted-';

/** A new id for the stand-in that takes a deleted player's place in their games. */
export const newDeletedPlayerId = () => PREFIX + crypto.randomUUID();

export const isDeletedPlayer = (userId: string | null | undefined) => !!userId?.startsWith(PREFIX);
