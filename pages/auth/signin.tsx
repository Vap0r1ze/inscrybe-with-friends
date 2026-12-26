import { hasGoogleSignIn, isLocalDevelopment } from '@/lib/environment';
import { localUsers } from '@/lib/local-users';
import { trpc } from '@/lib/trpc';
import { signIn } from 'next-auth/react';
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';
import styles from './signin.module.css';
import { Button } from '@/components/inputs/Button';
import { Avatar } from '@/components/ui/Avatar';
import { SignInError } from '@/components/SignInError';
import { Box } from '@/components/ui/Box';
import { Text } from '@/components/ui/Text';
import { SignInOptions } from '@/components/SignInOptions';

/** Where to go after signing in. Only pages of this site, because anyone can put something else in the link. */
function getReturnPage(callbackUrl: unknown) {
    if (typeof callbackUrl !== 'string') return '/play';
    const { origin } = window.location;
    try {
        const url = new URL(callbackUrl, origin);
        return url.origin === origin ? url.pathname + url.search : '/play';
    } catch {
        return '/play';
    }
}

export default function SignIn() {
    return isLocalDevelopment ? <LocalSignIn /> : <HostedSignIn />;
}

function HostedSignIn() {
    const router = useRouter();
    const { data: session, isPending } = trpc.user.getSession.useQuery(void 0, { refetchOnWindowFocus: false });
    // Auth.js comes back here when sign-in fails. Starting over right away would trap players who cancelled
    const errorCode = typeof router.query.error === 'string' ? router.query.error : null;

    useEffect(() => {
        if (!router.isReady || errorCode || isPending) return;
        const returnPage = getReturnPage(router.query.callbackUrl);
        // Signing in again while signed in would mean adding a second account, which players can't do
        if (session) window.location.replace(returnPage);
        else if (!hasGoogleSignIn) signIn('discord', { callbackUrl: returnPage });
    }, [router.isReady, router.query.callbackUrl, errorCode, isPending, session]);

    if (errorCode) return <SignInError code={errorCode} />;
    if (isPending || session || !hasGoogleSignIn) return null;
    return <SignInOptions callbackUrl={typeof router.query.callbackUrl === 'string' ? router.query.callbackUrl : '/play'} />;
}

function LocalSignIn() {
    const router = useRouter();
    const [pendingUser, setPendingUser] = useState<string>();
    const [error, setError] = useState<string>();

    const selectUser = async (userId: string) => {
        if (pendingUser) return;
        setPendingUser(userId);
        setError(undefined);
        const response = await fetch('/api/local-auth', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId }),
        });

        if (!response.ok) {
            setPendingUser(undefined);
            setError('Unable to create a local session.');
            return;
        }

        if (window.opener) {
            window.opener.postMessage({ type: 'signinResult', success: true }, window.location.origin);
            window.close();
            return;
        }
        window.location.assign(getReturnPage(router.query.callbackUrl));
    };

    return <main className={styles.page}>
        <div className={styles.brand}>
            <div className={styles.logo} aria-hidden />
            <div className={styles.brandText}>
                <Text size={16}>Inscrybe</Text>
                <Text className={styles.muted}>Local dev</Text>
            </div>
        </div>
        <Box className={styles.panel}>
            <div className={styles.header}>
                <h1><Text size={16}>Choose a player</Text></h1>
                <Text className={styles.note}>No Discord needed</Text>
            </div>
            <div className={styles.users}>
                {localUsers.map(user => <Button
                    key={user.id}
                    className={styles.user}
                    disabled={Boolean(pendingUser) && pendingUser !== user.id}
                    onClick={() => selectUser(user.id)}
                >
                    <Avatar name={user.name} size={18} />
                    <Text size={14}>{pendingUser === user.id ? 'Signing in...' : user.name}</Text>
                </Button>)}
            </div>
            {error && <p role="alert" className={styles.error}><Text>{error}</Text></p>}
        </Box>
        <Text className={styles.muted}>Each player is a separate account with their own decks</Text>
    </main>;
}
