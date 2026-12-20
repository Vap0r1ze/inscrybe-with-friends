import styles from './index.module.css';
import classNames from 'classnames';
import { Button } from '@/components/inputs/Button';
import { Asset } from '@/components/sprites/Asset';
import { Avatar } from '@/components/ui/Avatar';
import { Box } from '@/components/ui/Box';
import { Text } from '@/components/ui/Text';
import { trpc } from '@/lib/trpc';
import { useRouter } from 'next/router';

export default function Play() {
    const router = useRouter();
    const playerships = trpc.lobbies.getOwnPlayerships.useQuery(void 0, {
        refetchOnWindowFocus: false,
    });

    const createLobby = trpc.lobbies.create.useMutation({
        onSuccess: () => playerships.refetch(),
    });
    const onCreateLobby = () => {
        createLobby.mutate();
    };

    const openLobby = (lobbyId: string) => {
        router.push(`/play/lobby/${lobbyId}`);
    };

    const lobbies = playerships.data ?? [];

    return <div className={styles.playMenu}>
        <Box className={styles.lobbies}>
            <div className={styles.header}>
                <Text size={16}>Lobbies</Text>
                <Button onClick={onCreateLobby} disabled={createLobby.isPending} className={styles.newLobby}>
                    <Asset path="/assets/plus.png" />
                    <Text size={12}>Create<span className={styles.wideOnly}> Lobby</span></Text>
                </Button>
            </div>
            <div className={classNames(styles.lobbyList, {
                [styles.fetching]: playerships.isFetching,
            })}>
                {lobbies.map(({ lobby }) => (
                    <Button key={lobby.id} className={styles.lobby} onClick={() => openLobby(lobby.id)}>
                        <span className={styles.lobbyName}>
                            <Text size={12} fit>{lobby.name ?? `${lobby.owner.name}'s Lobby`}</Text>
                        </span>
                        <span className={styles.players}>
                            {lobby.playerships.map(({ userId, user }) => (
                                <Avatar key={userId} name={user.name} image={user.image} />
                            ))}
                        </span>
                    </Button>
                ))}
                {playerships.isFetching && !lobbies.length && (
                    <Text className={styles.muted}>Loading...</Text>
                )}
                {!playerships.isFetching && !lobbies.length && (
                    <Text className={styles.muted}>No lobbies yet</Text>
                )}
            </div>
            {createLobby.error && <div className={styles.error}>
                <Text>{createLobby.error.message}</Text>
            </div>}
            <Text className={styles.muted}>Share a lobby&apos;s link with a friend so they can join</Text>
        </Box>
        <Box className={styles.decks}>
            <Text size={16}>Decks</Text>
            <div className={styles.menuBtns}>
                <Button className={styles.menuBtn} onClick={() => router.push('/play/edit-decks')}>
                    <Text size={12}>Edit Decks</Text>
                </Button>
                <Button className={styles.menuBtn} onClick={() => router.push('/play/playtest')}>
                    <Text size={12}>Playtest</Text>
                </Button>
            </div>
        </Box>
    </div>;
}
