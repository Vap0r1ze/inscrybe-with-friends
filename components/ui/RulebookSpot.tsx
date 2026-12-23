import { CSSProperties, MouseEvent, ReactNode, useCallback } from 'react';
import { openInRulebook } from '@/hooks/useRulebook';
import { useLongPress } from '@/hooks/useLongPress';

export interface RulebookSpotProps {
    tag: string;
    className?: string;
    style?: CSSProperties;
    children?: ReactNode;
}
/** Something that opens its rulebook entry: right-click with a mouse, hold with a finger. */
export function RulebookSpot({ tag, className, style, children }: RulebookSpotProps) {
    const open = useCallback(() => openInRulebook(tag), [tag]);
    const longPress = useLongPress(open);
    const onContextMenu = (event: MouseEvent) => {
        event.preventDefault();
        open();
    };
    return <div className={className} style={style} onContextMenu={onContextMenu} {...longPress}>
        {children}
    </div>;
}
