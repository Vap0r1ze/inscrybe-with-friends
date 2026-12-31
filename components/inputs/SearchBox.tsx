import styles from './SearchBox.module.css';
import classNames from 'classnames';
import { useRef } from 'react';
import cursors from '@/styles/cursors.module.css';
import { Spritesheets } from '@/lib/spritesheets';
import { Sprite } from '../sprites/Sprite';

export interface SearchBoxProps {
    value: string;
    placeholder: string;
    className?: string;
    onChange: (value: string) => void;
}
export function SearchBox({ value, placeholder, className, onChange }: SearchBoxProps) {
    const inputRef = useRef<HTMLInputElement>(null);
    const clear = () => {
        onChange('');
        inputRef.current?.focus();
    };
    return <div className={classNames(styles.search, className)} role="search">
        <span className={styles.icon}><Sprite sheet={Spritesheets.icons} name="search" /></span>
        <input
            ref={inputRef}
            type="text"
            className={styles.input}
            placeholder={placeholder}
            aria-label={placeholder}
            value={value}
            onChange={event => onChange(event.target.value)}
            onKeyDown={event => event.key === 'Escape' && onChange('')}
        />
        {value && <button className={classNames(styles.clear, cursors.clickable)} aria-label="Clear search" data-tooltip="Clear search" onClick={clear}>
            <Sprite sheet={Spritesheets.icons} name="close" />
        </button>}
    </div>;
}
