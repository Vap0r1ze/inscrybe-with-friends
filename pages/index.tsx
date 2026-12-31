import styles from './index.module.css';
import { Button } from '@/components/inputs/Button';
import { Text } from '@/components/ui/Text';
import cursors from '@/styles/cursors.module.css';
import Link from 'next/link';
import classNames from 'classnames';
import { useEffect } from 'react';
import { useRouter } from 'next/router';
import { useInstalledApp } from '@/hooks/useInstalledApp';

const features = [
    { name: 'Build a deck', text: 'Pick your cards, and a side deck to back them up.' },
    { name: 'Challenge a friend', text: 'Send them a link. Anyone else with it can watch.' },
    { name: 'Fight a bot', text: 'Play by yourself, from easy to hard.' },
];

export default function Home() {
    const router = useRouter();
    const installed = useInstalledApp();
    useEffect(() => {
        if (installed) router.replace('/play');
    }, [installed, router]);
    if (installed) return null;

    return <main className={classNames(styles.home, styles.landing)}>
        <div className={styles.logo} role="img" aria-label="Inscrybe logo" />
        <div className={styles.title}>
            <h1>
                <Text size={24}>Inscrybe</Text>{' '}
                <Text size={14} className={styles.subtitle}>A multiplayer Inscryption fangame</Text>
            </h1>
        </div>
        <p className={styles.intro}>
            <Text size={12}>Play Inscryption&apos;s card battles online with friends, or by yourself against bots. Free in your browser.</Text>
        </p>
        <Button className={styles.play} href="/play">
            <Text size={16}>Play</Text>
        </Button>
        <div className={styles.features}>
            {features.map(({ name, text }) => <div key={name} className={styles.feature}>
                <h2><Text size={12}>{name}</Text></h2>
                <p><Text>{text}</Text></p>
            </div>)}
        </div>
        <p className={styles.credit}>
            <Text>
                An unofficial fangame based on Act&nbsp;2 of{' '}
                <a className={cursors.clickable} href="https://store.steampowered.com/app/1092790/Inscryption/" target="_blank">Inscryption</a>{' '}
                by <a className={cursors.clickable} href="https://www.danielmullinsgames.com/" target="_blank">Daniel Mullins</a>.
            </Text>
        </p>
        <p className={styles.credit}>
            <Text>
                <Link className={cursors.clickable} href="/credits">Credits</Link>
                {' · '}
                <Link className={cursors.clickable} href="/privacy">Privacy Policy</Link>
            </Text>
        </p>
    </main>;
}
