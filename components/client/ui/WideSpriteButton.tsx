import styles from './SpriteButton.module.css';
import { Spritesheet } from '@/lib/spritesheets';
import classNames from 'classnames';
import cursors from '@/styles/cursors.module.css';
import { WideSprite } from './WideSprite';

export interface WideSpriteButtonProps {
    sheet: Spritesheet;
    name: string;
    cap: number;
    selected?: boolean;
    disabled?: boolean;
    className?: string;
    onClick?: () => void;
}
/** SpriteButton stretched to its container's width (see WideSprite). */
export function WideSpriteButton({ disabled, selected, onClick, sheet, name, cap, className }: WideSpriteButtonProps) {
    let suffix = '';
    if (disabled) suffix = 'Disabled';
    if (selected) suffix = 'Selected';
    return <div className={classNames(styles.btn, className, disabled ? cursors.notAllowed : cursors.clickable, {
        [styles.disabled]: disabled,
    })} onClick={disabled ? undefined : onClick}>
        <WideSprite className={styles.normal} sheet={sheet} name={`${name}${suffix}`} cap={cap} />
        <WideSprite className={styles.hover} sheet={sheet} name={`${name}Hover`} cap={cap} style={{ position: 'absolute' }} />
        <WideSprite className={styles.active} sheet={sheet} name={`${name}Active`} cap={cap} style={{ position: 'absolute' }} />
    </div>;
}
