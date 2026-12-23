import styles from './Settings.module.css';
import classNames from 'classnames';
import { useRouter } from 'next/router';
import { openInRulebook } from '@/hooks/useRulebook';
import { isGamePage } from '@/lib/routes';
import { Sprite } from '../sprites/Sprite';
import { Spritesheets } from '@/lib/spritesheets';
import { HoverBorder } from '../ui/HoverBorder';

export function RulebookButton() {
    const inGame = isGamePage(useRouter().pathname);

    return <div
        className={classNames(styles.modalButton, inGame && styles.wideOnly)}
        data-hover-target
        data-hover-blip
        role="button"
        aria-label="Rulebook"
        onClick={() => openInRulebook('index:rules')}
    >
        <Sprite sheet={Spritesheets.icons} name="book" />
        <HoverBorder color="--ui-dark" inset={-2} />
    </div>;
}
