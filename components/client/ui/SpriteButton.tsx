import styles from './SpriteButton.module.css';
import { Spritesheet } from '@/lib/spritesheets';
import { Sprite } from '../../sprites/Sprite';
import classNames from 'classnames';
import cursors from '@/styles/cursors.module.css';
import { useRef } from 'react';
import { useKeybind } from '@/hooks/useKeybind';

export interface SpriteButtonProps {
    className?: string;
    sheet: Spritesheet;
    name: string;
    selected?: boolean;
    disabled?: boolean;
    hotkey?: string;
    onClick?: () => void;
}
export function SpriteButton({ className, disabled, selected, hotkey, onClick, sheet, name }: SpriteButtonProps) {
    const ref = useRef<HTMLDivElement>(null);
    useKeybind(hotkey, onClick, { enabled: !disabled, button: ref });
    let prefix = '';
    if (disabled) prefix = 'Disabled';
    if (selected) prefix = 'Selected';
    return <div ref={ref} className={classNames(styles.btn, className, disabled ? cursors.notAllowed : cursors.clickable, {
        [styles.disabled]: disabled,
    })} onClick={disabled ? undefined : onClick}>
        <Sprite className={styles.normal} sheet={sheet} name={`${name}${prefix}`} />
        <Sprite className={styles.hover} sheet={sheet} name={`${name}Hover`} />
        <Sprite className={styles.active} sheet={sheet} name={`${name}Active`} />
    </div>;
}
