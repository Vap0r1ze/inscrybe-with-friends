import styles from './index.module.css';
import classNames from 'classnames';
import { Button } from '@/components/inputs/Button';
import { Avatar } from '@/components/ui/Avatar';
import { Box } from '@/components/ui/Box';
import { Text } from '@/components/ui/Text';
import { Sprite } from '@/components/sprites/Sprite';
import { Spritesheets } from '@/lib/spritesheets';
import { trpc } from '@/lib/trpc';
import { ChallengeRow, EndedGameRow, LiveGameRow, useGameActions, useRematchUpdates } from '@/components/play/GameRows';
import { DeckPicker, DeckProblems } from '@/components/play/DeckPicker';
import { GameSettingsButton } from '@/components/play/GameSettings';
import { useRouter } from 'next/router';
import { useDeckPick } from '@/hooks/useDeckPick';
import { useGameSettings } from '@/hooks/useGameSettings';
import { useMusic } from '@/hooks/useMusic';

export default function Play() {
    const router = useRouter();
    useMusic('lobby');
    const queryOpts = { refetchOnWindowFocus: false } as const;
    const { settings: { deckRestrictions } } = useGameSettings();
    const decks = useDeckPick(void 0, void 0, deckRestrictions);
    const { deckId, problems } = decks;
    const ruleset = decks.decks.find(deck => deck.id === deckId)?.ruleset;
    const { settings } = useGameSettings(ruleset);
    const home = trpc.challenges.home.useQuery(void 0, queryOpts);
    const games = trpc.game.listOwn.useQuery(void 0, queryOpts);

    const createChallenge = trpc.challenges.create.useMutation({
        onSuccess: ({ code }) => router.push(`/play/vs/${code}`),
    });
    const onChallenge = () => {
        if (deckId) createChallenge.mutate({ deckId, settings });
    };

    const bots = trpc.bots.list.useQuery(void 0, queryOpts);
    // Bots play the ruleset of your deck, if they have one for it too
    const playableBots = (bots.data ?? []).filter(({ rulesets }) => !ruleset || rulesets.some(id => id === ruleset));
    const playBot = trpc.bots.play.useMutation({
        onSuccess: ({ gameId }) => router.push(`/play/game/${gameId}`),
    });

    const actions = useGameActions(() => games.refetch());
    useRematchUpdates();

    const now = Date.now();
    const liveGames = games.data?.live ?? [];
    const rematchOffers = games.data?.rematchOffers ?? [];
    const endedGames = (games.data?.ended ?? []).filter(game => !rematchOffers.some(offer => offer.id === game.id));
    const challenges = home.data?.challenges ?? [];
    const loading = games.isLoading || home.isLoading;
    const empty = !loading && !liveGames.length && !rematchOffers.length && !endedGames.length && !challenges.length;
    const totalGames = liveGames.length + challenges.length + (games.data?.finished ?? 0);

    return <div className={styles.playMenu}>
        <div className={styles.column}>
            <Box className={styles.panel}>
                <Text size={16}>New Game</Text>
                <Text size={12}>Your deck</Text>
                <DeckPicker decks={decks} />
                <GameSettingsButton ruleset={ruleset} />
                <Button
                    className={styles.challenge}
                    onClick={onChallenge}
                    disabled={!deckId || !!problems.length || createChallenge.isPending}
                >
                    <Text size={12}>Challenge a Friend</Text>
                </Button>
                <DeckProblems problems={problems} />
                {createChallenge.error && <Text size={12} className={styles.error}>{createChallenge.error.message}</Text>}
                {!!bots.data?.length && <>
                    <Text size={12}>Or play a bot</Text>
                    <div className={styles.bots}>
                        {playableBots.map(bot => <Button
                            key={bot.id}
                            className={styles.botTile}
                            disabled={!deckId || !!problems.length || playBot.isPending}
                            onClick={() => deckId && playBot.mutate({ botId: bot.id, deckId, settings })}
                        >
                            <Avatar name={bot.name} userId={bot.id} size={18} />
                            <span className={styles.botText}>
                                <Text className={styles.botName}>{bot.name}</Text>
                                <Text size={8} className={styles.botLevel}>{bot.level}</Text>
                            </span>
                        </Button>)}
                    </div>
                    {!playableBots.length && <Text className={styles.muted}>No bot has a deck for this ruleset yet</Text>}
                    {playBot.error && <Text size={12} className={styles.error}>{playBot.error.message}</Text>}
                </>}
            </Box>
        </div>
        <div className={styles.column}>
            <Button className={styles.editDecks} onClick={() => router.push('/play/edit-decks')}>
                <span className={styles.pencil}><Sprite sheet={Spritesheets.icons} name="pencil" /></span>
                <Text size={12} outline="var(--flow)">Edit Decks</Text>
            </Button>
            <Box className={classNames(styles.panel, { [styles.fetching]: games.isFetching })}>
                <div className={styles.panelHeader}>
                    <Text size={16}>Your games</Text>
                    {!!totalGames && <Button className={styles.seeAll} onClick={() => router.push('/play/games')}>
                        <Text>See All ({totalGames})</Text>
                    </Button>}
                </div>
                {rematchOffers.map(game => <EndedGameRow key={game.id} game={game} actions={actions} rematchOffered />)}
                {liveGames.map(game => <LiveGameRow key={game.id} game={game} actions={actions} now={now} />)}
                {challenges.map(challenge => <ChallengeRow key={challenge.code} challenge={challenge} now={now} />)}
                {endedGames.map(game => <EndedGameRow key={game.id} game={game} actions={actions} now={now} />)}
                {loading && <Text size={12} className={styles.muted}>Loading...</Text>}
                {empty && <Text size={12} className={styles.muted}>No games yet</Text>}
                {actions.error && <Text size={12} className={styles.error}>{actions.error}</Text>}
            </Box>
        </div>
    </div>;
}
