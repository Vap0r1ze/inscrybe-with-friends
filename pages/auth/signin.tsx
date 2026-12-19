import { isLocalDevelopment } from '@/lib/environment';
import { localUsers } from '@/lib/local-users';
import { signIn } from 'next-auth/react';
import { useEffect, useState } from 'react';

export default function SignIn() {
    const [pendingUser, setPendingUser] = useState<string>();
    const [error, setError] = useState<string>();

    useEffect(() => {
        if (!isLocalDevelopment) signIn('discord', { callbackUrl: '/auth/success' });
    }, []);

    if (!isLocalDevelopment) return null;

    const selectUser = async (userId: string) => {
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

    return <main style={{ maxWidth: 480, margin: '4rem auto', padding: '1rem' }}>
        <h1>Choose a local player</h1>
        <div style={{ display: 'grid', gap: '0.75rem' }}>
            {localUsers.map(user => <button
                key={user.id}
                disabled={Boolean(pendingUser)}
                onClick={() => selectUser(user.id)}
                style={{ padding: '0.75rem 1rem', cursor: 'pointer' }}
            >
                {pendingUser === user.id ? 'Signing in...' : user.name}
            </button>)}
        </div>
        {error && <p role="alert">{error}</p>}
    </main>;
}
