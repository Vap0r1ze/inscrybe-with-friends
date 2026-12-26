import { useState } from 'react';
import { signOut } from 'next-auth/react';
import { trpc } from '@/lib/trpc';
import { ConfirmModal } from '../ui/ConfirmModal';

/** Asks before deleting the signed-in player's account. */
export function DeleteAccountModal({ onClose }: { onClose: () => void }) {
    const [leaving, setLeaving] = useState(false);
    const deletion = trpc.user.delete.useMutation({
        onSuccess: () => {
            setLeaving(true);
            signOut({ callbackUrl: '/' });
        },
    });

    return <ConfirmModal
        title="Delete account?"
        confirmLabel="Delete"
        error={deletion.error?.message}
        busy={deletion.isPending || leaving}
        onConfirm={() => deletion.mutate()}
        onCancel={onClose}
    >
        Your decks and Discord details will be deleted, and games you are still playing will be forfeited. This can&apos;t be undone.
    </ConfirmModal>;
}
