import styles from './Button.module.css';
import { ReactNode } from 'react';
import Link from 'next/link';
import classNames from 'classnames';
import cursors from '@/styles/cursors.module.css';
import { HoverBorder } from '../ui/HoverBorder';

export interface ButtonProps {
    className?: string;
    children?: ReactNode;
    onClick?: () => void;
    /** Makes it a link to this page instead. */
    href?: string;
    disabled?: boolean;
    border?: string
    /** Shown as a tooltip, and read out by screen readers. */
    title?: string;
    expanded?: boolean;
}
export function Button({ className, children, onClick, href, disabled, border, title, expanded }: ButtonProps) {
    const props = {
        className: classNames(styles.button, className, disabled ? cursors.notAllowed : cursors.clickable, {
            [styles.disabled]: disabled,
        }),
        'data-hover-target': !disabled || null,
        'data-hover-blip': !disabled || null,
        'data-tooltip': title,
        'aria-label': title,
        'aria-expanded': expanded,
        onClick,
    };
    const content = <>
        {children}
        {/* 1em outside the border, following the lip as it changes on press */}
        {!disabled && <HoverBorder inset={-2} bottom="calc(-1em - var(--edge))" color={border} />}
    </>;

    if (href && !disabled) return <Link href={href} {...props}>{content}</Link>;
    return <button disabled={disabled} {...props}>{content}</button>;
}
