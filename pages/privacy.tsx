import styles from './document.module.css';
import Link from 'next/link';
import { ReactNode } from 'react';
import { Text } from '@/components/ui/Text';
import { useHomeHref } from '@/hooks/useInstalledApp';

const DISCORD_LINK = 'https://discord.gg/me2Me5ztMz';

function Section({ title, children }: { title: string, children: ReactNode }) {
    return <section className={styles.section}>
        <h2><Text size={12}>{title}</Text></h2>
        {children}
    </section>;
}

export default function Privacy() {
    const homeHref = useHomeHref();
    return <main className={styles.page}>
        <Link href={homeHref} className={styles.header}>
            <div className={styles.logo} aria-hidden />
            <h1><Text size={16}>Privacy Policy</Text></h1>
        </Link>
        <p><Text className={styles.muted}>For Inscrybe, on the web and on Android. Last updated January 2, 2027.</Text></p>

        <Section title="What we save">
            <ul>
                <li><Text>From Discord when you sign in: your user ID, username, profile picture and the sign-in tokens Discord gives us.</Text></li>
                <li><Text>From Google when you sign in: only an ID for your account. We don&apos;t ask for your name, email address or picture.</Text></li>
                <li><Text>The name you pick for yourself.</Text></li>
                <li><Text>From playing: your decks, your games and every move in them, and when they happened.</Text></li>
                <li><Text>If you turn on notifications: the address your browser gives us to send them to, for each device.</Text></li>
                <li><Text>Logs of what happens on the site, like sign-ins, games and errors. They can include your player ID and name, and are kept for 30 days.</Text></li>
            </ul>
            <p><Text>Discord also tells us your email address, to check that it is verified. We don&apos;t save it.</Text></p>
        </Section>

        <Section title="What we use it for">
            <p><Text>To sign you in, run your games, show your history, fix problems and see how the game is played. There are no ads, and we don&apos;t sell your data.</Text></p>
        </Section>

        <Section title="Who can see it">
            <ul>
                <li><Text>Other players can see your name, profile picture and games. Anyone with a game&apos;s link can watch it.</Text></li>
                <li><Text>The companies that run the site for us handle the data it needs: Vercel (hosting), Neon and Upstash (databases), Pusher (live games) and Axiom (logs).</Text></li>
                <li><Text>Notifications reach your device through your browser&apos;s maker, such as Google, Apple or Mozilla. They are encrypted, so it can&apos;t read them.</Text></li>
            </ul>
        </Section>

        <Section title="On your device">
            <p><Text>A cookie keeps you signed in. Your settings are saved in your browser.</Text></p>
        </Section>

        <Section title="How we protect it">
            <p><Text>Everything sent between you and Inscrybe is encrypted.</Text></p>
        </Section>

        <Section title="Deleting your data">
            <p><Text>
                We keep your account until you delete it, in Account Settings or on the <Link className={styles.link} href="/delete-account">account deletion page</Link>.
                That page lists what is removed and what stays.
            </Text></p>
        </Section>

        <Section title="Questions">
            <p><Text>Ask Vap0r1ze, who runs Inscrybe, on <a className={styles.link} href={DISCORD_LINK} target="_blank">Discord</a>.</Text></p>
        </Section>
    </main>;
}
