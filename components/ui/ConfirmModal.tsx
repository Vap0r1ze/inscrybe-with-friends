import styles from './ConfirmModal.module.css';
import { ReactNode } from 'react';
import classNames from 'classnames';
import { Button } from '@/components/inputs/Button';
import { Modal } from './Modal';
import { Text } from './Text';

export interface ConfirmModalProps {
    title: string;
    children?: ReactNode;
    confirmLabel: string;
    cancelLabel?: string;
    confirmFirst?: boolean;
    /** Shown under the message, e.g. when the confirmed action failed */
    error?: string;
    /** Locks the modal while the confirmed action runs */
    busy?: boolean;
    onConfirm: () => void;
    onCancel: () => void;
}
export function ConfirmModal({ title, children, confirmLabel, cancelLabel = 'Cancel', confirmFirst, error, busy, onConfirm, onCancel }: ConfirmModalProps) {
    return <Modal title={title} role="alertdialog" locked={busy} onClose={onCancel}>
        {children && <Text size={12}>{children}</Text>}
        {error && <Text size={12}>{error}</Text>}
        <div className={classNames(styles.actions, { [styles.confirmFirst]: confirmFirst })}>
            <Button className={styles.button} disabled={busy} onClick={onCancel}>
                <Text size={12}>{cancelLabel}</Text>
            </Button>
            <Button className={classNames(styles.button, styles.confirm)} border="--ui" disabled={busy} onClick={onConfirm}>
                <Text size={12}>{confirmLabel}</Text>
            </Button>
        </div>
    </Modal>;
}
