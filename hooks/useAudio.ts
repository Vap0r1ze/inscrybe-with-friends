import { random } from '@/lib/utils';
import { throttle } from 'lodash';
import { useSettingsStore } from './useSettings';
import { isClient } from '@/lib/utils';
import * as Tone from 'tone';
import { Action } from '@/lib/engine/Actions';
import { Event } from '@/lib/engine/Events';
import { Fight } from '@/lib/engine/Fight';
import { eventSound } from './eventPresentation';

// Music

// TODO

// SFX

declare global {
    interface Window {
        SfxBuffers: Tone.ToneAudioBuffers;
    }
}

export type Sound = keyof typeof files;

const files = {
    blip: 'crunch_blip.wav',
    rulebookOpen: 'rulebook_open.mp3',
    rulebookFlip: ['rulebook_flip_1.mp3', 'rulebook_flip_2.mp3', 'rulebook_flip_3.mp3'],
    bellRing: 'toneless_ring.mp3',
    attack: 'attack_nature.wav',
    death: 'death.wav',
    sac: 'sacrifice.wav',
    select: 'beep.wav',
    hammer: 'crunch_blip_2.wav',
    spend: 'spend.mp3',
    error: 'toneless_negate.wav',
    points: 'crunch_blip_2.wav',
    loseLife: 'lose_life.mp3',
};
const buffers = isClient ? new Tone.ToneAudioBuffers({
    urls: Object.fromEntries([...new Set(Object.values(files).flat())].map(file => [file, file])),
    baseUrl: '/audio/',
}) : null as never;

const volumes: Partial<Record<Sound, number>> = {
    blip: 0.7,
    bellRing: 1,
    hammer: 0.8,
    attack: 0.9,
    death: 0.9,
    sac: 0.9,
    select: 1.2,
    rulebookOpen: 0.9,
    rulebookFlip: 0.9,
    error: 0.9,
    points: 0.6,
};

/** Plays a sound once. `rate` below 1 slows it down, and lowers its pitch with it, like slowed tape. */
function playSound(sound: Sound, rate = 1) {
    const file = files[sound];
    const volume = useSettingsStore.getState().getVolume('sfx') * (volumes[sound] ?? 1);
    if (volume <= 0) return;
    const player = new Tone.Player(buffers.get(Array.isArray(file) ? random(file) : file)).toDestination();
    player.volume.value = 20 * Math.log(volume);
    player.playbackRate = rate;
    player.onstop = () => player.dispose();
    player.start();
}
const soundPlayers: Partial<Record<Sound, () => void>> = {
    blip: throttle(() => playSound('blip'), 100, { trailing: false }),
};

const ready = () => buffers.loaded && !buffers.disposed;

export function triggerSound(sound: Sound) {
    if (!ready() || Tone.now() < 1) return;
    try {
        if (soundPlayers[sound]) soundPlayers[sound]!();
        else playSound(sound);
    } catch (error) {
        console.error(error);
    }
}

export function triggerActionSound(action: Action) {
    if (action.type === 'bellRing') triggerSound('bellRing');
    if (action.type === 'hammer') triggerSound('hammer');
    if (action.type === 'activate') triggerSound('select');
}
/**
 * Plays the sound eventPresentation gives an event, slowed to the animation speed (but never sped up).
 * Events don't throttle, so two quick blips both play.
 */
export function triggerEventSound(event: Event, fight: Fight<'player'>) {
    const sound = eventSound(event, fight);
    if (!sound || !ready()) return;
    const speed = useSettingsStore.getState().animationSpeed;
    try {
        playSound(sound, Number.isFinite(speed) && speed > 0 ? Math.min(speed, 1) : 1);
    } catch (error) {
        console.error(error);
    }
}

// Development
if (isClient) {
    window.SfxBuffers?.dispose();
    window.SfxBuffers = buffers;
}
