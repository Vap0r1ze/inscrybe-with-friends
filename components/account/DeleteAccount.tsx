import { useState } from 'react';
import { signOut } from 'next-auth/react';
import { trpc } from '@/lib/trpc';
import { useInstalledApp } from '@/hooks/useInstalledApp';
import { ConfirmModal } from '../ui/ConfirmModal';

/** Asks before deleting the signed-in player's account. */
export function DeleteAccountModal({ onClose }: { onClose: () => void }) {
    const installed = useInstalledApp();
    const [leaving, setLeaving] = useState(false);
    const deletion = trpc.user.delete.useMutation({
        onSuccess: () => {
            setLeaving(true);
            // The app has no home page, and its Play menu would go straight to sign-in
            signOut({ callbackUrl: installed ? '/delete-account' : '/' });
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
        Your decks and sign-in details will be deleted, and games you are still playing will be forfeited. This can&apos;t be undone.
    </ConfirmModal>;
}
