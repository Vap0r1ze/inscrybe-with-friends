import styles from './Tools.module.css';
import { useState } from 'react';
import classNames from 'classnames';
import Link from 'next/link';
import { useClickOutside } from '@mantine/hooks';
import { trpc } from '@/lib/trpc';
import { pageNames } from '@/lib/routes';
import { Spritesheets } from '@/lib/spritesheets';
import { Button } from '../inputs/Button';
import { Sprite } from '../sprites/Sprite';
import { Text } from '../ui/Text';

const TOOL_PAGES = ['/play/playtest', '/play/bots', '/play/animations'];

/** Links to the admin pages. Only admins see it. */
export function Tools() {
    const { data: isAdmin } = trpc.user.isAdmin.useQuery(void 0, { refetchOnWindowFocus: false });
    const [open, setOpen] = useState(false);
    const ref = useClickOutside<HTMLDivElement>(() => setOpen(false));

    if (!isAdmin) return null;

    return <div ref={ref} className={styles.tools} onKeyDown={event => event.key === 'Escape' && setOpen(false)}>
        <Button className={styles.button} onClick={() => setOpen(open => !open)}>
            <Text>Tools</Text>
            <span className={classNames(styles.caret, { [styles.open]: open })}>
                <Sprite sheet={Spritesheets.icons} name="caret" />
            </span>
        </Button>
        {open && <div className={styles.menu}>
            {TOOL_PAGES.map(href => <Link key={href} href={href} className={styles.link} data-hover-blip>
                <Text>{pageNames[href]}</Text>
            </Link>)}
        </div>}
    </div>;
}
