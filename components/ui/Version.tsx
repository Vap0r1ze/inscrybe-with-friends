import { Text } from './Text';

const version = process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || 'dev';

export function Version({ className }: { className?: string }) {
    return <Text className={className}>Alpha ({ version })</Text>;
}
