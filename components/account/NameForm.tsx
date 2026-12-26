import styles from './NameForm.module.css';
import { ReactNode, useId, useState } from 'react';
import classNames from 'classnames';
import { trpc } from '@/lib/trpc';
import { MAX_NAME_LENGTH, cleanPlayerName } from '@/lib/playerNames';
import { Button } from '../inputs/Button';
import { Text } from '../ui/Text';

export interface NameFormProps {
    /** The current name, or empty for a player who hasn't picked one yet. */
    name: string;
    /** Above the field. Without one, the field is only named for screen readers. */
    label?: string;
    button: ReactNode;
    /** Puts the button under the field instead of beside it. */
    stacked?: boolean;
    className?: string;
}
/** Lets the signed-in player change the name others see. */
export function NameForm({ name: savedName, label, button, stacked, className }: NameFormProps) {
    const id = useId();
    const [name, setName] = useState(savedName);
    const utils = trpc.useUtils();
    const rename = trpc.user.rename.useMutation({
        onSuccess: () => utils.user.getSession.invalidate(),
    });
    const cleaned = cleanPlayerName(name);
    const canSave = !!cleaned && cleaned !== savedName && !rename.isPending;

    return <form
        className={classNames(styles.form, stacked && styles.stacked, className)}
        onSubmit={event => {
            event.preventDefault();
            if (canSave) rename.mutate({ name }, { onSuccess: () => setName(cleaned) });
        }}
    >
        {label && <label htmlFor={id}><Text size={12}>{label}</Text></label>}
        <div className={styles.row}>
            <div className={styles.box}>
                <input
                    id={id}
                    className={styles.input}
                    value={name}
                    maxLength={MAX_NAME_LENGTH}
                    autoComplete="off"
                    spellCheck={false}
                    aria-label={label ? undefined : 'Name'}
                    onChange={event => setName(event.target.value)}
                />
            </div>
            <Button className={styles.save} disabled={!canSave}>{button}</Button>
        </div>
        {rename.error && <p role="alert"><Text>Your name wasn&apos;t saved. Try again in a moment.</Text></p>}
    </form>;
}
