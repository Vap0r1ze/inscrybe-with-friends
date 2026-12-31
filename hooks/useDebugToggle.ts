import { useEffect, useState } from 'react';

export function useDebugToggle(): boolean {
    const [debug, setDebug] = useState(false);
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.code === 'KeyD' && e.shiftKey) setDebug(debug => !debug);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, []);
    return debug;
}
