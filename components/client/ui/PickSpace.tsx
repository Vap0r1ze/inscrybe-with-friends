import styles from '../Board.module.css';
import classNames from 'classnames';
import { ReactNode } from 'react';
import { Sprite } from '@/components/sprites/Sprite';
import { Spritesheets } from '@/lib/spritesheets';
import cursors from '@/styles/cursors.module.css';

export interface PickSpaceProps {
    overlay?: string;
    onClick?: () => void;
    children?: ReactNode;
}
export function PickSpace({ overlay, onClick, children }: PickSpaceProps) {
    return <div className={classNames(styles.slot, onClick ? cursors.clickable : styles.notTarget)} onClick={onClick}>
        {overlay && <>
            <Sprite className={styles.target} sheet={Spritesheets.pickOverlays} name={overlay} />
            <Sprite className={styles.targetHover} sheet={Spritesheets.pickOverlays} name={`${overlay}Hover`} />
        </>}
        {children}
    </div>;
}
