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
    /** Shown under the message, e.g. when the confirmed action failed */
    error?: string;
    /** Locks the modal while the confirmed action runs */
    busy?: boolean;
    onConfirm: () => void;
    onCancel: () => void;
}
export function ConfirmModal({ title, children, confirmLabel, error, busy, onConfirm, onCancel }: ConfirmModalProps) {
    return <Modal title={title} role="alertdialog" locked={busy} onClose={onCancel}>
        <Text size={12}>{children}</Text>
        {error && <Text size={12}>{error}</Text>}
        <div className={styles.actions}>
            <Button className={styles.button} disabled={busy} onClick={onCancel}>
                <Text size={12}>Cancel</Text>
            </Button>
            <Button className={classNames(styles.button, styles.confirm)} border="--ui" disabled={busy} onClick={onConfirm}>
                <Text size={12}>{confirmLabel}</Text>
            </Button>
        </div>
    </Modal>;
}
