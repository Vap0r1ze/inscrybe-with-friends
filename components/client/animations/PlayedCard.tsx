import { usePresence, useAnimate, useReducedMotionConfig, AnimationPlaybackControls } from 'motion/react';
import { useClientProp } from '@/hooks/useClientStore';
import { ReactNode, useEffect, useRef } from 'react';
import { positions } from '@/lib/engine/utils';
import { FieldPos } from '@/lib/engine/Card';
import { SigilEffects } from './SigilEffects';
import { ATTACK_IMPACT, ATTACK_LEAN_EM, ROW_PITCH_EM, eventSeconds, rowIndex } from './timing';

const getParents = (el: HTMLElement, selector?: string) => {
    const parents: HTMLElement[] = [];
    for (let parent = el.parentElement; parent; parent = parent.parentElement) {
        if (!selector || parent.matches(selector)) parents.push(parent);
    }
    return parents;
};

export interface PlayedCardProps {
    opposing?: boolean
    children?: ReactNode
    lane: number
    /**
     * The card's `Card.uid`. Board keys cards by it, so a card that moves or is pushed mounts fresh
     * in its new lane and slides in from the old one. Without one (a client loaded from a save made
     * before uids), the card stays keyed by lane and pops into place instead.
     */
    uid?: number
}
export function PlayedCard({ children, opposing, lane, uid }: PlayedCardProps) {
    const slides = uid != null;
    const [animation] = useClientProp('animating');
    const [isPresent, safeToRemove] = usePresence();
    const [scope, animate] = useAnimate<HTMLDivElement>();
    const reducedMotion = useReducedMotionConfig();
    const lastAnimationRef = useRef<typeof animation>(undefined);
    // The step that was playing when this card mounted: if it's a push, this card is one it shifted.
    const mountedDuringRef = useRef(animation);

    useEffect(() => {
        if (!isPresent && !animation) return safeToRemove?.();
        if (!animation) return void (lastAnimationRef.current = null);

        const el = scope.current;

        const { event } = animation;
        const pos: FieldPos = [opposing ? 'opposing' : 'player', lane];
        const is = (cmpPos: FieldPos) => positions.isSameField(cmpPos, pos);
        const rowOf = (pos: FieldPos) => rowIndex(pos[0]);
        const zEls = [el, ...getParents(el, '[data-z-plane]')];

        const controls: AnimationPlaybackControls[] = [];
        // Cards that arrive by moving stay hidden until the moving copy lands.
        let hidden = false;

        // A sliding card leaves its old lane at once: the copy in its new lane slides over from here.
        if (!isPresent && slides && (event.type === 'move' || event.type === 'push')) {
            safeToRemove?.();
            return;
        }

        // Exit animations
        if (!isPresent) {
            if (event.type === 'move') {
                // Move away
                const dx = (event.to[1] - event.from[1]) * 100;
                const dy = (rowOf(event.to) - rowOf(event.from)) * 100;
                controls.push(animate(el, { x: `${dx}%`, y: `${dy}%` }, { duration: eventSeconds('move') }));
            } else if (event.type === 'perish' && is(event.pos)) {
                // Die
                controls.push(animate(el, { opacity: 0 }, { duration: eventSeconds('perish') }));
            } else if (event.type === 'push') { // NOTE: The moving cards should be the only exiting element in the push event
                // Move away
                const dx = event.dx * 100;
                controls.push(animate(el, { x: `${dx}%` }, { duration: eventSeconds('push') }));
            } else if (event.type === 'transform' && is(event.pos)) {
                controls.push(animate(el, { opacity: [1, 0] }, { duration: eventSeconds('transform') }));
            }
        }

        // Enter animations
        if (isPresent) {
            if (event.type === 'play' && is(event.pos)) {
                // Fade in
                controls.push(animate(el, { opacity: [0, 1] }, { duration: eventSeconds('play') }));
            } else if (event.type === 'move' && (is(event.to) || event.swap && is(event.from)) && !event.failed && slides) {
                // Slide in from where it was
                const from = is(event.to) ? event.from : event.to;
                const dx = (from[1] - lane) * 100;
                const dy = (rowOf(from) - rowOf(pos)) * ROW_PITCH_EM;
                controls.push(animate(el, { x: [`${dx}%`, '0%'], y: [`${dy}em`, '0em'] }, { duration: eventSeconds('move'), ease: 'easeInOut' }));
            } else if (event.type === 'move' && is(event.to) && !event.failed) {
                // Pop in
                hidden = true;
            } else if (event.type === 'move' && is(event.from) && event.failed) {
                // Shake
                controls.push(animate(el, {
                    x: ['0%', '10%', '-10%', '0%'],
                }, { duration: eventSeconds('move'), ease: 'easeInOut' }));
            } else if (event.type === 'attack' && is(event.from)) {
                // Attack
                const dx = (event.to[1] - event.from[1]) * ATTACK_LEAN_EM;
                const dy = (rowOf(event.to) - rowOf(event.from)) * 100;
                controls.push(animate(el, {
                    x: ['0', '0', '0', `${dx}em`, '0'],
                    y: ['0%', `${-dy/8}%`, `${-dy/8}%`, `${dy/4}%`, `${dy/4}%`, '0%'],
                }, { duration: eventSeconds('attack'), ease: 'easeOut' }));
                zEls.forEach(zEl => zEl.style.zIndex = '1');
            } else if (event.type === 'attack' && is(event.to) && !event.direct) {
                // Hit
                const dy = (rowOf(event.to) - rowOf(event.from)) * 1;
                const duration = eventSeconds('attack');
                controls.push(animate(el, {
                    x: ['0%', '10%', '-10%', '0%'],
                    y: ['0%', `${dy}%`, '0%'],
                }, { duration: duration * (1 - ATTACK_IMPACT), delay: duration * ATTACK_IMPACT, ease: 'easeOut' }));
            } else if (event.type === 'push' && slides && mountedDuringRef.current === animation && pos[0] === event.from[0] && !event.failed) {
                // Every card a push shifts mounts fresh in its new lane: slide in from the last one
                controls.push(animate(el, { x: [`${-event.dx * 100}%`, '0%'] }, { duration: eventSeconds('push'), ease: 'easeInOut' }));
            } else if (event.type === 'push' && is([event.from[0], event.from[1] + event.dx]) && !event.failed) {
                // Pop in
                hidden = true;
            } else if (event.type === 'push' && is(event.from) && event.failed) {
                // Shake
                controls.push(animate(el, {
                    x: ['0%', '10%', '-10%', '0%'],
                }, { duration: eventSeconds('push'), ease: 'easeInOut' }));
            } else if (event.type === 'transform' && is(event.pos)) {
                controls.push(animate(el, { opacity: [0, 1] }, { duration: eventSeconds('transform') }));
            } else if (event.type === 'newSigil' && event.pos[0] === 'field' && is(event.pos[1]) && !reducedMotion) {
                controls.push(animate(el, {
                    y: ['0em', '0em', '2em', '2em', '0em'],
                }, { duration: eventSeconds('newSigil'), times: [0, 0.5, 0.51, 0.75, 0.76] }));
            } else if (event.type === 'loseSigil' && event.sigil === 'armored' && is(event.pos) && !reducedMotion) {
                controls.push(animate(el, {
                    x: ['2em', '2em', '-1em', '-1em', '0em'],
                }, { duration: eventSeconds('loseSigil'), times: [0, 0.15, 0.16, 0.3, 0.31] }));
            }
        }

        if (hidden) el.style.visibility = 'hidden';

        return () => {
            // Jump to the end rather than freeze mid-way, so no card is left offset or faded.
            controls.forEach(c => c.complete());
            if (hidden) el.style.visibility = '';
            zEls.forEach(zEl => zEl.style.zIndex = '');
            if (lastAnimationRef.current !== animation) safeToRemove?.();
            lastAnimationRef.current = animation;
        };
    }, [isPresent, animation, safeToRemove, animate, scope, lane, opposing, slides, reducedMotion]);

    return <div ref={scope}>
        {children}
        {isPresent && <SigilEffects pos={[opposing ? 'opposing' : 'player', lane]} />}
    </div>;
}
