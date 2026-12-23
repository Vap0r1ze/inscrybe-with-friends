import styles from './Modal.module.css';
import { ReactNode, useEffect } from 'react';
import classNames from 'classnames';
import { Box } from './Box';
import { Text } from './Text';

export interface ModalProps {
    title: string;
    children?: ReactNode;
    className?: string;
    wide?: boolean;
    role?: 'dialog' | 'alertdialog';
    /** Keeps the modal open, e.g. while an action runs */
    locked?: boolean;
    onClose: () => void;
}
export function Modal({ title, children, className, wide, role = 'dialog', locked, onClose }: ModalProps) {
    useEffect(() => {
        function onKeyDown(event: KeyboardEvent) {
            if (event.key === 'Escape' && !locked) onClose();
        }
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [locked, onClose]);

    return <div
        className={styles.backdrop}
        role={role}
        aria-modal
        aria-label={title}
        onClick={() => { if (!locked) onClose(); }}
    >
        <Box className={classNames(styles.modal, className, { [styles.wide]: wide })} onClick={event => event.stopPropagation()}>
            <Text size={16}>{title}</Text>
            {children}
        </Box>
    </div>;
}
