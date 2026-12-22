import styles from './Breadcrumbs.module.css';
import { ReactNode } from 'react';
import { Text } from '../ui/Text';
import { intersperseFn } from '@/lib/utils';
import { useRouter } from 'next/router';
import classNames from 'classnames';
import cursors from '@/styles/cursors.module.css';

type Part = {
    name: string;
    params?: number;
    parts?: Partial<Record<string, Part>>;
};
const rootParts: Partial<Record<string, Part>> = {
    play: {
        name: 'Play',
        parts: {
            playtest: {
                name: 'Playtest',
            },
            vs: {
                name: 'Challenge',
                params: 1,
            },
            games: {
                name: 'Games',
            },
            bots: {
                name: 'Bots',
            },
            animations: {
                name: 'Animations',
            },
            game: {
                name: 'Game',
                params: 1,
            },
            replay: {
                name: 'Replay',
                params: 1,
            },
            'edit-decks': {
                name: 'Edit Decks',
            },
        },
    },
};

function parsePathname(pathname: string) {
    const paths: (Part & { href: string })[] = [];
    const parts = pathname.slice(1).split('/');

    let currentParts = rootParts;
    let href = '';
    for (let i = 0; i < parts.length; i++) {
        const path = currentParts[parts[i]];
        if (!path) return [];

        href += '/' + parts[i];
        if (path.params) {
            i += path.params;
            href += '/' + parts[i];
        };

        paths.push({ ...path, href });
        currentParts = path.parts ?? {};
    }

    return paths;
}

export function Breadcrumbs() {
    const router = useRouter();
    const paths = parsePathname(router.asPath);
    const crumbs = paths.slice(0, -1);
    const current = paths.at(-1);

    // Text size is set on the crumbs (so the ellipsis matches it); each Text uses 1em of it.
    const size = 1;
    const pathEls: ReactNode[] = [];

    for (const crumb of crumbs) {
        pathEls.push(<div key={crumb.name} className={classNames(styles.crumb, cursors.clickable)} onClick={() => {
            router.push(crumb.href);
        }}>
            <Text size={size}>{crumb.name}</Text>
        </div>);
    }
    if (current) pathEls.push(<div key={current.name} className={classNames(styles.crumb, styles.current)}>
        <Text size={size}>{current.name}</Text>
    </div>);

    return <div className={styles.crumbs}>
        {intersperseFn(pathEls, (i) => <Text key={`sep${i}`} size={size} className={styles.sep}>&gt;</Text>)}
    </div>;
}
