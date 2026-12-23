import styles from './Settings.module.css';
import { useState } from 'react';
import { ScreenEffects, VolumeType, useReducedMotion, useScreenEffects, useSettingsStore } from '@/hooks/useSettings';
import { triggerSound } from '@/hooks/useAudio';
import { Sprite } from '../sprites/Sprite';
import { Spritesheets } from '@/lib/spritesheets';
import { HoverBorder } from '../ui/HoverBorder';
import { Box } from '../ui/Box';
import { Text } from '../ui/Text';
import { Range } from '../inputs/Range';
import { Button } from '../inputs/Button';
import { useShallow } from 'zustand/shallow';
import classNames from 'classnames';

const DISCORD_LINK = 'https://discord.gg/me2Me5ztMz';

export function Settings() {
    const [open, setOpen] = useState(false);

    return <>
        <div
            className={styles.modalButton}
            data-hover-target
            data-hover-blip
            onClick={() => setOpen(open => !open)}
        >
            <Sprite sheet={Spritesheets.icons} name="settings" />
            <HoverBorder color="--ui-dark" inset={-2} />
        </div>
        {open && <div className={styles.backdrop} onClick={() => setOpen(false)}>
            <Box className={styles.modal} onClick={event => event.stopPropagation()}>
                <VolumeSetting type="all" />
                <VolumeSetting type="music" />
                <VolumeSetting type="sfx" />
                <ScreenEffectsSetting />
                <AnimationsSetting />
                <a className={styles.discordLink} href={DISCORD_LINK} target="_blank">
                    <Button className={styles.discordButton} border="--discord-dark"><Text size={12}>Join Discord</Text></Button>
                </a>
            </Box>
        </div>}
    </>;
}

const volumeLabel: Record<VolumeType, string> = {
    all: 'MASTER VOLUME',
    music: 'MUSIC VOLUME',
    sfx: 'SOUND EFFECT VOLUME',
};
/** Phones put - and + beside the label, so long labels get a shorter form */
const shortVolumeLabel: Partial<Record<VolumeType, string>> = {
    sfx: 'EFFECTS VOLUME',
};
function VolumeSetting({ type }: { type: VolumeType }) {
    const [volume, setVolume] = useSettingsStore(useShallow((state) => [state.volume[type], state.setVolume]));

    const onChange = (vol: number) => {
        setVolume(type, vol);
        triggerSound('select');
    };

    const label = shortVolumeLabel[type]
        ? <>
            <Text className={styles.wideOnly} size={16}>{volumeLabel[type]}</Text>
            <Text className={styles.narrowOnly} size={16}>{shortVolumeLabel[type]}</Text>
        </>
        : <Text size={16}>{volumeLabel[type]}</Text>;

    return <Range label={label} min={0} max={1} steps={10} value={volume} onChange={onChange} type="sound" />;
}

const screenEffectsLabel: Record<ScreenEffects, string> = {
    full: 'Full',
    light: 'Light',
};
function ScreenEffectsSetting() {
    const screenEffects = useScreenEffects();
    const setScreenEffects = useSettingsStore(state => state.setScreenEffects);

    return <OptionsSetting
        label="SCREEN EFFECTS"
        options={[['full', screenEffectsLabel.full], ['light', screenEffectsLabel.light]]}
        value={screenEffects}
        onPick={setScreenEffects}
    />;
}

function AnimationsSetting() {
    const reducedMotion = useReducedMotion();
    const setReducedMotion = useSettingsStore(state => state.setReducedMotion);

    return <OptionsSetting
        label="ANIMATIONS"
        options={[['full', 'Full'], ['reduced', 'Reduced']]}
        value={reducedMotion ? 'reduced' : 'full'}
        onPick={picked => setReducedMotion(picked === 'reduced')}
    />;
}

interface OptionsSettingProps<T extends string> {
    label: string;
    options: [T, string][];
    value: T;
    onPick: (value: T) => void;
}
function OptionsSetting<T extends string>({ label, options, value, onPick }: OptionsSettingProps<T>) {
    const pick = (option: T) => {
        onPick(option);
        triggerSound('select');
    };

    return <div className={styles.group}>
        <Text size={16}>{label}</Text>
        <div className={styles.options}>
            {options.map(([option, optionLabel]) => (
                <Button
                    key={option}
                    className={classNames(styles.option, value === option && styles.picked)}
                    onClick={() => pick(option)}
                >
                    <Text>{optionLabel}</Text>
                </Button>
            ))}
        </div>
    </div>;
}
