/** Uploaded avatars are square PNGs this many pixels wide, saved as data URLs. */
export const AVATAR_SIZE = 128;

const PNG_DATA_URL = /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/;
// Even a picture of pure noise fits at that size
const MAX_LENGTH = 100_000;

export const isUploadedAvatar = (image: string) => image.length <= MAX_LENGTH && PNG_DATA_URL.test(image);

/** Turns a picked picture into an avatar: the middle square, scaled to size. Only works in the browser. */
export async function readAvatar(file: File) {
    const picture = await createImageBitmap(file);
    const side = Math.min(picture.width, picture.height);

    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = AVATAR_SIZE;
    const context = canvas.getContext('2d')!;
    // Keep small pixel art sharp
    context.imageSmoothingEnabled = side > AVATAR_SIZE;
    context.imageSmoothingQuality = 'high';
    context.drawImage(picture, (picture.width - side) / 2, (picture.height - side) / 2, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
    picture.close();
    return canvas.toDataURL('image/png');
}

export const STARTER_AVATARS = '/assets/avatars/';
const starters = ['adder', 'bat', 'bullfrog', 'cat', 'elk', 'raven', 'stoat', 'wolfCub'];

/** A picture for new players who don't bring one from Discord. */
export const getStarterAvatar = () => `${STARTER_AVATARS}${starters[Math.floor(Math.random() * starters.length)]}.png`;
