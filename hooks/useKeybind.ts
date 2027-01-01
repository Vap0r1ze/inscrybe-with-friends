import { RefObject, useEffect, useRef } from 'react';

export interface KeybindOptions {
    enabled?: boolean;
    button?: RefObject<HTMLElement | null>;
}

export function useKeybind(code: string | undefined, onPress: (() => void) | undefined, { enabled = true, button }: KeybindOptions = {}) {
    const latest = useRef({ onPress, enabled });
    useEffect(() => {
        latest.current = { onPress, enabled };
    });

    useEffect(() => {
        if (!code) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.code !== code || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
            if (event.defaultPrevented || isTyping(event.target)) return;
            if (button && !isReachable(button.current)) return;
            event.preventDefault();
            if (!event.repeat && latest.current.enabled) latest.current.onPress?.();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [code, button]);
}

function isTyping(target: EventTarget | null): boolean {
    return target instanceof HTMLElement
        && (target.isContentEditable || target.matches('input, textarea, select'));
}

function isReachable(element: HTMLElement | null): boolean {
    if (!element) return false;
    const { left, top, width, height } = element.getBoundingClientRect();
    if (!width || !height) return false;
    return element.contains(document.elementFromPoint(left + width / 2, top + height / 2));
}
