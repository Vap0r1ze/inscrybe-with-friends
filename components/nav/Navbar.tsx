import styles from './Navbar.module.css';
import classNames from 'classnames';
import Link from 'next/link';
import { trpc } from '@/lib/trpc';
import { Avatar } from '../ui/Avatar';
import { Text } from '../ui/Text';
import { Settings } from './Settings';
import { RulebookButton } from './RulebookButton';
import { Breadcrumbs } from './Breadcrumbs';
import { DiscordPopup } from './popups/DiscordPopup';
import { Fullscreen } from './Fullscreen';
import { Tools } from './Tools';
import { Button } from '../inputs/Button';
import { startSignIn } from '@/hooks/useSignIn';
import { useHomeHref } from '@/hooks/useInstalledApp';
import { useRouter } from 'next/router';
import { isGamePage } from '@/lib/routes';

export interface NavbarProps {
    className?: string;
}
export function Navbar({ className }: NavbarProps) {
    const { data: session, isPending } = trpc.user.getSession.useQuery(void 0, {
        refetchOnWindowFocus: false,
    });
    const user = session?.user;
    const router = useRouter();
    const homeHref = useHomeHref();

    return <div className={classNames(styles.nav, className)}>
        <Link href={homeHref} className={styles.logo} aria-label="Home" />
        <Breadcrumbs />
        {router.pathname === '/play' && <Tools />}
        <div style={{ flex: 1 }} />
        {user && <div className={styles.user}>
            <Avatar name={user.name} userId={user.id} light />
            <Text size={12} className={styles.userName}>{user.name}</Text>
        </div>}
        {!user && !isPending && <Button className={styles.signIn} onClick={startSignIn}><Text>Sign In</Text></Button>}
        {isGamePage(router.pathname) && <Fullscreen />}
        <RulebookButton />
        <Settings />
        {/* It's addressed to players, and would cover the game for someone who only came to watch */}
        {user && <DiscordPopup />}
    </div>;
}
