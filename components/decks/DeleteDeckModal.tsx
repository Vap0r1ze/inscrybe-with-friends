import { useState } from 'react';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import type { DeckEditor } from '@/hooks/useDeckEditor';

export function DeleteDeckModal({ editor, onClose }: { editor: DeckEditor, onClose: () => void }) {
    const { saved, isDeleting, remove } = editor;
    const [failed, setFailed] = useState(false);
    if (!saved) return null;

    const onDelete = async () => {
        setFailed(false);
        try {
            await remove();
            onClose();
        } catch {
            setFailed(true);
        }
    };
    const count = saved.cards.main.length;
    return <ConfirmModal
        title="Delete deck?"
        confirmLabel="Delete"
        error={failed ? 'Could not delete the deck. Try again.' : undefined}
        busy={isDeleting}
        onConfirm={onDelete}
        onCancel={onClose}
    >
        {`"${saved.name}" and its ${count} card${count === 1 ? '' : 's'} will be deleted. This can't be undone.`}
    </ConfirmModal>;
}
