import styles from './Settings.module.css';
import { useState } from 'react';
import Link from 'next/link';
import { ScreenEffects, VolumeType, useReducedMotion, useScreenEffects, useSettingsStore } from '@/hooks/useSettings';
import { trpc } from '@/lib/trpc';
import { PushProblem, usePushNotifications } from '@/hooks/usePushNotifications';
import { triggerSound } from '@/hooks/useAudio';
import { useMuffledMusic } from '@/hooks/useMusic';
import { Sprite } from '../sprites/Sprite';
import { Spritesheets } from '@/lib/spritesheets';
import { HoverBorder } from '../ui/HoverBorder';
import { Modal } from '../ui/Modal';
import { Text } from '../ui/Text';
import { Version } from '../ui/Version';
import { Range } from '../inputs/Range';
import { Button } from '../inputs/Button';
import { useShallow } from 'zustand/shallow';
import classNames from 'classnames';

const DISCORD_LINK = 'https://discord.gg/me2Me5ztMz';

export function Settings() {
    const [open, setOpen] = useState(false);
    useMuffledMusic(open);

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
        {open && <Modal title="Settings" wide onClose={() => setOpen(false)}>
            <VolumeSetting type="all" />
            <VolumeSetting type="music" />
            <HiddenMusicSetting />
            <VolumeSetting type="sfx" />
            <ScreenEffectsSetting />
            <AnimationsSetting />
            <NotificationsSetting />
            <a className={styles.discordLink} href={DISCORD_LINK} target="_blank">
                <Button className={styles.discordButton} border="--discord-dark"><Text size={12}>Join Discord</Text></Button>
            </a>
            <div className={styles.links}>
                <Link className={styles.link} href="/credits"><Text>Credits</Text></Link>
                <Link className={styles.link} href="/privacy"><Text>Privacy Policy</Text></Link>
                <Version className={styles.version} />
            </div>
        </Modal>}
    </>;
}

const volumeLabel: Record<VolumeType, string> = {
    all: 'Master volume',
    music: 'Music volume',
    sfx: 'Effects volume',
};
function VolumeSetting({ type }: { type: VolumeType }) {
    const [volume, setVolume] = useSettingsStore(useShallow((state) => [state.volume[type], state.setVolume]));

    const onChange = (vol: number) => {
        setVolume(type, vol);
        triggerSound('select');
    };

    const label = <Text size={12}>{volumeLabel[type]}</Text>;
    return <Range label={label} min={0} max={1} steps={10} value={volume} onChange={onChange} type="sound" />;
}

function HiddenMusicSetting() {
    const [hiddenMusic, setHiddenMusic] = useSettingsStore(useShallow(state => [state.hiddenMusic, state.setHiddenMusic]));

    return <OptionsSetting
        label="Music in background"
        options={[['off', 'Off'], ['quiet', 'Quiet'], ['normal', 'Normal']]}
        value={hiddenMusic}
        onPick={setHiddenMusic}
    />;
}

const screenEffectsLabel: Record<ScreenEffects, string> = {
    full: 'Full',
    light: 'Light',
};
function ScreenEffectsSetting() {
    const screenEffects = useScreenEffects();
    const setScreenEffects = useSettingsStore(state => state.setScreenEffects);

    return <OptionsSetting
        label="Screen effects"
        options={[['full', screenEffectsLabel.full], ['light', screenEffectsLabel.light]]}
        value={screenEffects}
        onPick={setScreenEffects}
    />;
}

function AnimationsSetting() {
    const reducedMotion = useReducedMotion();
    const setReducedMotion = useSettingsStore(state => state.setReducedMotion);

    return <OptionsSetting
        label="Animations"
        options={[['full', 'Full'], ['reduced', 'Reduced']]}
        value={reducedMotion ? 'reduced' : 'full'}
        onPick={picked => setReducedMotion(picked === 'reduced')}
    />;
}

const pushProblemText: Record<PushProblem, string> = {
    blocked: 'Your browser is blocking notifications. Allow them for this site, then try again.',
    install: 'Add Inscrybe to your Home Screen first, then turn this on in the app.',
    failed: 'That didn\'t work. Try again in a moment.',
};
function NotificationsSetting() {
    const { data: session } = trpc.user.getSession.useQuery(void 0, { refetchOnWindowFocus: false });
    const push = usePushNotifications(!!session);
    if (!push) return null;

    return <div className={styles.group}>
        <OptionsSetting
            label="Notifications"
            options={[['off', 'Off'], ['on', 'On']]}
            value={push.on ? 'on' : 'off'}
            onPick={picked => push.pick(picked === 'on')}
            phoneRow
        />
        {push.problem && <div className={styles.problem}><Text>{pushProblemText[push.problem]}</Text></div>}
    </div>;
}

interface OptionsSettingProps<T extends string> {
    label: string;
    options: [T, string][];
    value: T;
    onPick: (value: T) => void;
    phoneRow?: boolean;
}
function OptionsSetting<T extends string>({ label, options, value, onPick, phoneRow }: OptionsSettingProps<T>) {
    const pick = (option: T) => {
        onPick(option);
        triggerSound('select');
    };

    return <div className={classNames(styles.group, phoneRow && styles.phoneRow)}>
        <Text size={12}>{label}</Text>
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
