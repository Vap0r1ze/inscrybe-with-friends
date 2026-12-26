import styles from './document.module.css';
import Link from 'next/link';
import { useState } from 'react';
import { trpc } from '@/lib/trpc';
import { startSignIn } from '@/hooks/useSignIn';
import { DeleteAccountModal } from '@/components/account/DeleteAccount';
import { Button } from '@/components/inputs/Button';
import { Text } from '@/components/ui/Text';
import { useHomeHref } from '@/hooks/useInstalledApp';

export default function DeleteAccount() {
    const homeHref = useHomeHref();
    const { data: session, isPending } = trpc.user.getSession.useQuery();
    const [confirming, setConfirming] = useState(false);

    return <main className={styles.page}>
        <Link href={homeHref} className={styles.header}>
            <div className={styles.logo} aria-hidden />
            <h1><Text size={16}>Delete Account</Text></h1>
        </Link>
        <p><Text>Delete your Inscrybe account here, or in the game under Account Settings, which opens from your picture at the top.</Text></p>

        <section className={styles.section}>
            <h2><Text size={12}>Deleted right away</Text></h2>
            <ul>
                <li><Text>Your name, profile picture and link to Discord or Google</Text></li>
                <li><Text>All of your decks, and their share codes</Text></li>
                <li><Text>Your open challenges. Games you are still playing are forfeited</Text></li>
            </ul>
        </section>
        <section className={styles.section}>
            <h2><Text size={12}>What stays</Text></h2>
            <ul>
                <li><Text>Finished games and their replays, with you shown as &quot;Deleted player&quot;</Text></li>
                <li><Text>Logs from before, for up to 30 days</Text></li>
            </ul>
        </section>

        {!isPending && (session
            ? <>
                <p><Text className={styles.muted}>Signed in as {session.user.name}</Text></p>
                <Button className={styles.action} onClick={() => setConfirming(true)}><Text size={12}>Delete Account</Text></Button>
            </>
            : <Button className={styles.action} onClick={startSignIn}><Text size={12}>Sign In to Delete</Text></Button>)}
        {confirming && <DeleteAccountModal onClose={() => setConfirming(false)} />}
    </main>;
}
