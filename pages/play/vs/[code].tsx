import styles from './[code].module.css';
import { PageTitle } from '@/components/SiteHead';
import { Button } from '@/components/inputs/Button';
import { DeckPicker, DeckProblems } from '@/components/play/DeckPicker';
import { ChangedSettings } from '@/components/play/GameSettings';
import { Avatar } from '@/components/ui/Avatar';
import { Box } from '@/components/ui/Box';
import { Text } from '@/components/ui/Text';
import { subscribeChallengeAccepted } from '@/lib/pusher';
import type { GameSettings } from '@/lib/gameSettings';
import { trpc } from '@/lib/trpc';
import { formatDuration } from '@/lib/utils';
import { useMediaQuery } from '@mantine/hooks';
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';
import { useDeckPick } from '@/hooks/useDeckPick';
import { useMusic } from '@/hooks/useMusic';
import { useSignIn } from '@/hooks/useSignIn';
import { getChallengePreview } from '@/server/challenge-preview';
import type { GetServerSideProps } from 'next';

// The link's preview in chat apps, which are never signed in. _app.tsx passes it to SiteHead.
export const getServerSideProps: GetServerSideProps = async ({ params, req }) => {
    // Moving here from another page of the site needs no preview
    if (req.url?.startsWith('/_next/')) return { props: {} };
    return { props: { challengePreview: await getChallengePreview(String(params?.code).toUpperCase()) } };
};

export default function ChallengePage() {
    const router = useRouter();
    useMusic('muffled');
    const code = typeof router.query.code === 'string' ? router.query.code.toUpperCase() : '';
    const [watching, setWatching] = useState(false);

    const session = trpc.user.getSession.useQuery(void 0, { refetchOnWindowFocus: false });
    const challenge = trpc.challenges.get.useQuery({ code }, {
        enabled: !!code,
        // Watchers and the challenger check now and then in case a realtime message is missed
        refetchInterval: query => {
            const data = query.state.data;
            if (data?.status !== 'open') return false;
            return watching || data.forSomeoneElse ? 3000 : data.isMine ? 10_000 : false;
        },
    });

    const data = challenge.data;
    const gameId = data?.status === 'started' ? data.gameId : null;
    useEffect(() => {
        if (gameId) router.replace(`/play/game/${gameId}`);
    }, [gameId]); // eslint-disable-line react-hooks/exhaustive-deps

    const signedIn = !!session.data;
    useEffect(() => {
        if (!signedIn) return;
        return subscribeChallengeAccepted(message => {
            if (message.code === code) router.push(`/play/game/${message.gameId}`);
        });
    }, [code, signedIn]); // eslint-disable-line react-hooks/exhaustive-deps

    // Accepting takes an account. Once the game has started, the link leads to it without one
    const mustSignIn = data?.status === 'open' && !session.data && !session.isPending;
    useSignIn(mustSignIn);

    if (!data || data.status === 'started' || mustSignIn) return <div className={styles.page}>
        <Box className={styles.panel}><Text size={12}>{challenge.error?.message ?? 'Loading...'}</Text></Box>
    </div>;

    if (data.status === 'missing') return <div className={styles.page}>
        <Box className={styles.panel}>
            <Text size={16}>This challenge is gone</Text>
            <Text size={12}>It expired or was cancelled. Ask for a new link.</Text>
            <Button className={styles.wide} onClick={() => router.push('/play')}><Text size={12}>Back to Play</Text></Button>
        </Box>
    </div>;

    const me = session.data?.user;
    return <div className={styles.page}>
        <PageTitle name={data.isMine ? 'Waiting for your friend' : `${data.from.name}'s challenge`} />
        {data.isMine
            ? <Waiting code={code} from={data.from} ruleset={data.ruleset} settings={data.settings} expiresAt={data.expiresAt} />
            : (watching || data.forSomeoneElse)
                ? <Box className={styles.panel}>
                    <Text size={16}>{data.forSomeoneElse ? `${data.from.name} is waiting on a rematch` : `${data.from.name}'s challenge`}</Text>
                    <Text size={12}>The game opens here as soon as it starts, and you can watch.</Text>
                    <Button className={styles.wide} onClick={() => router.push('/play')}><Text size={12}>Back to Play</Text></Button>
                </Box>
                : <Accept
                    code={code}
                    from={data.from}
                    me={me}
                    ruleset={data.ruleset}
                    settings={data.settings}
                    onWatch={() => setWatching(true)}
                />}
    </div>;
}

type User = { id: string; name: string };

function Versus({ left, right }: { left?: User | null; right?: User | null }) {
    return <div className={styles.versus}>
        <div className={styles.side}>
            <Avatar name={left?.name ?? '?'} userId={left?.id} size={28} />
            <Text>{left?.name ?? '?'}</Text>
        </div>
        <div className={styles.vs}><Text size={14}>vs</Text></div>
        <div className={styles.side}>
            <Avatar name={right?.name ?? '?'} userId={right?.id} size={28} />
            <Text>{right?.name ?? '?'}</Text>
        </div>
    </div>;
}

function Waiting({ code, from, ruleset, settings, expiresAt }: { code: string; from: User; ruleset: string; settings: GameSettings; expiresAt: number }) {
    const router = useRouter();
    const [link, setLink] = useState('');
    const [copied, setCopied] = useState(false);
    // Desktop browsers can have a share menu too, but Copy Link is enough there
    const isTouch = useMediaQuery('(pointer: coarse)') ?? false;
    const canShare = isTouch && !!navigator.share;
    useEffect(() => setLink(`${window.location.origin}/play/vs/${code}`), [code]);

    const onCopy = () => {
        navigator.clipboard.writeText(link).then(() => setCopied(true)).catch(() => {});
    };
    const onShare = () => {
        navigator.share({ title: `${from.name} challenges you`, url: link }).catch(() => {});
    };

    const cancel = trpc.challenges.cancel.useMutation({ onSuccess: () => router.push('/play') });

    return <Box className={styles.panel}>
        <Text size={16}>Waiting for your friend</Text>
        <Versus left={from} right={null} />
        <ChangedSettings settings={settings} ruleset={ruleset} />
        <Text size={12}>Challenge link</Text>
        <input className={styles.link} readOnly value={link} onFocus={e => e.target.select()} aria-label="Challenge link" />
        <div className={styles.row}>
            {canShare && <Button className={styles.primary} onClick={onShare}><Text size={12}>Share Link</Text></Button>}
            <Button className={canShare ? styles.grow : styles.primary} onClick={onCopy}>
                <Text size={12}>{copied ? 'Copied' : 'Copy Link'}</Text>
            </Button>
        </div>
        <Text size={12}>It starts as soon as they tap Accept. After that, this link lets anyone else watch. It expires in {formatDuration(expiresAt - Date.now())}.</Text>
        <Button className={styles.wide} onClick={() => cancel.mutate({ code })} disabled={cancel.isPending}>
            <Text size={12}>Cancel Challenge</Text>
        </Button>
        {cancel.error && <Text size={12} className={styles.error}>{cancel.error.message}</Text>}
    </Box>;
}

function Accept({ code, from, me, ruleset, settings, onWatch }: {
    code: string;
    from: User;
    me?: User;
    ruleset: string;
    settings: GameSettings;
    onWatch: () => void;
}) {
    const router = useRouter();
    const decks = useDeckPick(ruleset, void 0, settings.deckRestrictions);
    const { deckId, problems } = decks;

    const accept = trpc.challenges.accept.useMutation({
        onSuccess: ({ gameId }) => router.push(`/play/game/${gameId}`),
    });

    return <Box className={styles.panel}>
        <Text size={16}>{from.name} challenges you!</Text>
        <Versus left={from} right={me} />
        <ChangedSettings settings={settings} ruleset={ruleset} />
        <Text size={12}>Your deck</Text>
        <DeckPicker decks={decks} filtered />
        <DeckProblems problems={problems} />
        <Button
            className={styles.primary}
            onClick={() => deckId && accept.mutate({ code, deckId })}
            disabled={!deckId || !!problems.length || accept.isPending}
        >
            <Text size={12}>Accept</Text>
        </Button>
        <Button className={styles.wide} onClick={onWatch}><Text size={12}>Just Watch</Text></Button>
        {accept.error && <Text size={12} className={styles.error}>{accept.error.message}</Text>}
    </Box>;
}
