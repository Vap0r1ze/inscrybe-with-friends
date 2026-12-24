import { random } from '@/lib/utils';
import { throttle } from 'lodash';
import { VolumeType, useSettingsStore } from './useSettings';
import { isClient } from '@/lib/utils';
import * as Tone from 'tone';
import { Action } from '@/lib/engine/Actions';
import { Event } from '@/lib/engine/Events';
import { Fight } from '@/lib/engine/Fight';
import { eventSound } from './eventPresentation';

/** The volume a player set, in dB, plus `gain`. Halving a slider is -6 dB, and 0 is silent. */
export function getVolumeDb(type: VolumeType, gain = 0) {
    return Tone.gainToDb(useSettingsStore.getState().getVolume(type)) + gain;
}

// SFX (music is in useMusic)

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
    attack: 'attack_nature.mp3',
    death: 'death.mp3',
    sac: 'sacrifice.mp3',
    select: 'beep.mp3',
    hammer: 'crunch_blip_2.wav',
    spend: 'spend.mp3',
    error: 'toneless_negate.mp3',
    points: 'crunch_blip_2.wav',
    loseLife: 'lose_life.mp3',
};
const buffers = isClient ? new Tone.ToneAudioBuffers({
    urls: Object.fromEntries([...new Set(Object.values(files).flat())].map(file => [file, file])),
    baseUrl: '/audio/',
}) : null as never;

/**
 * How much each file is raised or lowered, in dB, so sounds of one group play equally loud.
 * Levels are the loudest 0.4s in LUFS, at full volume.
 */
const gains: Record<string, number> = {
    // Big moments: -17
    'sacrifice.mp3': -4.6,
    'death.mp3': -3.4,
    'attack_nature.mp3': -1.9,
    'crunch_blip_2.wav': -2.9,
    // Things to notice: -21
    'toneless_ring.mp3': 4.6,
    'lose_life.mp3': 2.7,
    'toneless_negate.mp3': 3.3,
    // Interface: -25
    'beep.mp3': 10.4,
    'crunch_blip.wav': -3.9,
    'spend.mp3': 4.3,
    'rulebook_open.mp3': -2.4,
    'rulebook_flip_1.mp3': -4.2,
    'rulebook_flip_2.mp3': -2.7,
    'rulebook_flip_3.mp3': 2.1,
};

/** Plays a sound once. `rate` below 1 slows it down, and lowers its pitch with it, like slowed tape. */
function playSound(sound: Sound, rate = 1) {
    const options = files[sound];
    const file = Array.isArray(options) ? random(options) : options;
    const volume = getVolumeDb('sfx', gains[file]);
    if (volume === -Infinity) return;
    const player = new Tone.Player(buffers.get(file)).toDestination();
    player.volume.value = volume;
    player.playbackRate = rate;
    player.onstop = () => player.dispose();
    player.start();
}
const soundPlayers: Partial<Record<Sound, () => void>> = {
    blip: throttle(() => playSound('blip'), 100, { trailing: false }),
};

const ready = () => buffers.loaded && !buffers.disposed;

export function triggerSound(sound: Sound, rate = 1) {
    if (!ready() || Tone.now() < 1) return;
    try {
        if (soundPlayers[sound]) soundPlayers[sound]!();
        else playSound(sound, rate);
    } catch (error) {
        console.error(error);
    }
}

export function triggerActionSound(type: Action['type'], rate = 1) {
    if (type === 'bellRing') triggerSound('bellRing', rate);
    if (type === 'hammer') triggerSound('hammer', rate);
    if (type === 'activate') triggerSound('select', rate);
}
/**
 * Plays the sound eventPresentation gives an event, slowed to the speed its client plays at (but never sped up).
 * Events don't throttle, so two quick blips both play.
 */
export function triggerEventSound(event: Event, fight: Fight<'player'>, speed: number) {
    const sound = eventSound(event, fight);
    if (!sound || !ready()) return;
    try {
        playSound(sound, Math.min(speed, 1));
    } catch (error) {
        console.error(error);
    }
}

// Development
if (isClient) {
    window.SfxBuffers?.dispose();
    window.SfxBuffers = buffers;
}
