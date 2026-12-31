import styles from './games.module.css';
import classNames from 'classnames';
import { Button } from '@/components/inputs/Button';
import { Box } from '@/components/ui/Box';
import { Text } from '@/components/ui/Text';
import { ChallengeRow, EndedGameRow, LiveGameRow, useGameActions, useRematchUpdates } from '@/components/play/GameRows';
import { trpc } from '@/lib/trpc';
import { ReactNode, useState } from 'react';
import { useMusic } from '@/hooks/useMusic';

type Tab = 'all' | 'live' | 'challenges' | 'finished';

export default function Games() {
    useMusic('lobby', { muffled: true });
    const queryOpts = { refetchOnWindowFocus: false } as const;
    const games = trpc.game.listOwn.useQuery(void 0, queryOpts);
    const home = trpc.challenges.home.useQuery(void 0, queryOpts);
    const history = trpc.game.history.useInfiniteQuery({}, {
        ...queryOpts,
        getNextPageParam: page => page.nextCursor,
    });
    const actions = useGameActions(() => {
        games.refetch();
        history.refetch();
    });

    useRematchUpdates();

    const [tab, setTab] = useState<Tab>('all');

    const now = Date.now();
    const liveGames = games.data?.live ?? [];
    const challenges = home.data?.challenges ?? [];
    const finishedGames = history.data?.pages.flatMap(page => page.games) ?? [];
    const rematchOffers = new Set(games.data?.rematchOffers.map(game => game.id));
    const finishedCount = games.data?.finished ?? 0;
    const loading = games.isLoading || home.isLoading || history.isLoading;
    const empty = !loading && !liveGames.length && !challenges.length && !finishedGames.length;

    const show = (section: Tab) => tab === 'all' || tab === section;

    return <div className={styles.page}>
        <Box className={classNames(styles.panel, { [styles.fetching]: games.isFetching || history.isFetching })}>
            <div className={styles.header}>
                <Text size={16}>All games</Text>
                {games.data && <Text className={styles.muted}>{games.data.won} won, {games.data.lost} lost</Text>}
            </div>
            <div className={styles.tabs}>
                <TabButton tab="all" current={tab} onPick={setTab}>All</TabButton>
                <TabButton tab="live" current={tab} onPick={setTab}>
                    Ongoing<Wide> ({liveGames.length})</Wide>
                </TabButton>
                <TabButton tab="challenges" current={tab} onPick={setTab}>
                    Waiting<Wide> ({challenges.length})</Wide>
                </TabButton>
                <TabButton tab="finished" current={tab} onPick={setTab}>
                    Ended<Wide> ({finishedCount})</Wide>
                </TabButton>
            </div>

            {show('live') && !!liveGames.length && <Section title="Ongoing">
                {liveGames.map(game => <LiveGameRow key={game.id} game={game} actions={actions} now={now} />)}
            </Section>}
            {show('challenges') && !!challenges.length && <Section title="Waiting">
                {challenges.map(challenge => <ChallengeRow key={challenge.code} challenge={challenge} now={now} />)}
            </Section>}
            {show('finished') && !!finishedGames.length && <Section title="Ended">
                {finishedGames.map(game => <EndedGameRow
                    key={game.id}
                    game={game}
                    actions={actions}
                    rematchOffered={rematchOffers.has(game.id)}
                />)}
                {history.hasNextPage && <Button
                    className={styles.loadMore}
                    onClick={() => history.fetchNextPage()}
                    disabled={history.isFetchingNextPage}
                >
                    <Text>{history.isFetchingNextPage ? 'Loading...' : 'Load More'}</Text>
                </Button>}
            </Section>}

            {loading && <Text size={12} className={styles.muted}>Loading...</Text>}
            {empty && <Text size={12} className={styles.muted}>No games yet</Text>}
            {!loading && !empty && tab === 'live' && !liveGames.length && <Text size={12} className={styles.muted}>No ongoing games</Text>}
            {!loading && !empty && tab === 'challenges' && !challenges.length && <Text size={12} className={styles.muted}>No open challenges</Text>}
            {!loading && !empty && tab === 'finished' && !finishedGames.length && <Text size={12} className={styles.muted}>No ended games</Text>}
            {actions.error && <Text size={12} className={styles.error}>{actions.error}</Text>}
        </Box>
    </div>;
}

function TabButton({ tab, current, onPick, children }: {
    tab: Tab;
    current: Tab;
    onPick: (tab: Tab) => void;
    children: ReactNode;
}) {
    return <Button className={classNames(styles.tab, { [styles.activeTab]: tab === current })} onClick={() => onPick(tab)}>
        <Text>{children}</Text>
    </Button>;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
    return <div className={styles.section}>
        <Text size={12} className={styles.muted}>{title}</Text>
        {children}
    </div>;
}

function Wide({ children }: { children: ReactNode }) {
    return <span className={styles.wideOnly}>{children}</span>;
}
