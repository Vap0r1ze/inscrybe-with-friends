import styles from './document.module.css';
import credits from './credits.module.css';
import Link from 'next/link';
import classNames from 'classnames';
import { PortraitSprite } from '@/components/sprites/PortraitSprite';
import { Text } from '@/components/ui/Text';
import { useHomeHref } from '@/hooks/useInstalledApp';

interface Credit {
    name: string;
    role: string | string[];
    portrait: string;
    href?: string;
}

const sections: { title: string, people: Credit[], footer?: string }[] = [
    {
        title: 'Inscrybe',
        people: [
            { name: 'Vap0r1ze', role: 'Code and music', portrait: 'stoat', href: 'https://github.com/Vap0r1ze' },
        ],
    },
    {
        title: 'Original game',
        people: [
            { name: 'Daniel Mullins Games', role: 'The game this is based on, its card art and sounds', portrait: 'squirrel', href: 'https://www.danielmullinsgames.com/' },
        ],
    },
    {
        title: 'Card and sigil art',
        people: [
            { name: 'syntaxevasion', role: [
                'Cards: Bat, Beaver, Bee, Beehive, Chime, Child 13, Cockroach, Corpse Maggots, Dam, The Daus, Empty Vessel, Great White, Greater Smoke, Mantis, Mothman, Porcupine, Pronghorn, Rattler, Raven Egg, River Snapper, Sparrow, Strange Larva, Strange Pupa, Turkey Vulture and Worker Ant',
                'Sigils: Bees Within, Bellist, Corpse Eater, Dam Builder and Made of Stone',
            ], portrait: 'greatWhite' },
        ],
    },
    {
        title: 'Rescrypted',
        people: [
            { name: 'inversefireman', role: 'Creator, artist, maintenance', portrait: 'masterOB' },
            { name: 'nevernamed', role: 'Creator, artist', portrait: 'bullfrog' },
            { name: 'answearingmachine', role: 'Maintenance, programming, card and sigil art', portrait: 'bombMaiden' },
            { name: 'Pixel Profligate', role: 'Various card art', portrait: 'tombRobber' },
        ],
        footer: 'Various cards and sigils courtesy of Grimoramod by Arackulele, Cardplay Advance by Catboy Stinkbug, and PKCM by DivisionByZorro.',
    },
    {
        title: 'Inscrybe ruleset',
        people: [
            { name: '107zxz', role: 'IMF card changes', portrait: 'plasmaJimmy', href: 'https://github.com/107zxz/inscr-onln' },
        ],
    },
];

export default function Credits() {
    const homeHref = useHomeHref();
    return <main className={styles.page}>
        <Link href={homeHref} className={styles.header}>
            <div className={styles.logo} aria-hidden />
            <h1><Text size={16}>Credits</Text></h1>
        </Link>
        {sections.map(({ title, people, footer }) => <section key={title} className={styles.section}>
            <h2><Text size={12}>{title}</Text></h2>
            <ul className={credits.people}>
                {people.map(({ name, role, portrait, href }) => <li key={name} className={credits.person}>
                    <div className={credits.portrait} aria-hidden><PortraitSprite portrait={portrait} /></div>
                    <div className={credits.text}>
                        {href
                            ? <a className={styles.link} href={href} target="_blank"><Text size={12}>{name}</Text></a>
                            : <Text size={12}>{name}</Text>}
                        {[role].flat().map(line => <Text key={line} className={classNames(styles.muted, credits.role)}>{line}</Text>)}
                    </div>
                </li>)}
            </ul>
            {footer && <p><Text className={styles.muted}>{footer}</Text></p>}
        </section>)}
    </main>;
}
