import { useEffect, useRef } from 'react';

/**
 * Calls onFrame with a frame counter from 0 to fps - 1, fps times a second.
 * It runs outside React, so animating something with it causes no re-renders.
 */
export function useFrameCallback(fps: number, onFrame: (frame: number) => void) {
    const onFrameRef = useRef(onFrame);
    useEffect(() => {
        onFrameRef.current = onFrame;
    });

    useEffect(() => {
        let frame = 0;
        const interval = window.setInterval(() => {
            frame = (frame + 1) % fps;
            onFrameRef.current(frame);
        }, 1e3 / fps);
        return () => window.clearInterval(interval);
    }, [fps]);
}
