import styles from './Button.module.css';
import { ReactNode } from 'react';
import classNames from 'classnames';
import cursors from '@/styles/cursors.module.css';
import { HoverBorder } from '../ui/HoverBorder';

export interface ButtonProps {
    className?: string;
    children?: ReactNode;
    onClick?: () => void;
    disabled?: boolean;
    border?: string
    /** Shown as a tooltip, and read out by screen readers. */
    title?: string;
}
export function Button({ className, children, onClick, disabled, border, title }: ButtonProps) {
    return <button
        className={classNames(styles.button, className, disabled ? cursors.notAllowed : cursors.clickable, {
            [styles.disabled]: disabled,
        })}
        data-hover-target={!disabled || null}
        data-hover-blip={!disabled || null}
        data-tooltip={title}
        aria-label={title}
        disabled={disabled}
        onClick={onClick}
    >
        {children}
        {/* 1em outside the border, following the lip as it changes on press */}
        {!disabled && <HoverBorder inset={-2} bottom="calc(-1em - var(--lip))" color={border} />}
    </button>;
}
