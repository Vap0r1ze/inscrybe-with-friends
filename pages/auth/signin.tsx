import { isLocalDevelopment } from '@/lib/environment';
import { localUsers } from '@/lib/local-users';
import { signIn } from 'next-auth/react';
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';
import styles from './signin.module.css';
import { Button } from '@/components/inputs/Button';
import { Avatar } from '@/components/ui/Avatar';
import { SignInError } from '@/components/SignInError';
import { Box } from '@/components/ui/Box';
import { Text } from '@/components/ui/Text';

export default function SignIn() {
    const [pendingUser, setPendingUser] = useState<string>();
    const [error, setError] = useState<string>();

    const router = useRouter();
    // Auth.js comes back here when Discord sign-in fails. Starting over right away would trap players who cancelled
    const errorCode = typeof router.query.error === 'string' ? router.query.error : null;

    useEffect(() => {
        if (isLocalDevelopment || !router.isReady || errorCode) return;
        signIn('discord', { callbackUrl: '/auth/success' });
    }, [router.isReady, errorCode]);

    if (errorCode) return <SignInError code={errorCode} />;
    if (!isLocalDevelopment) return null;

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
        window.location.assign('/play');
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
