import { spawn } from 'node:child_process';

const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
const env = {
    ...process.env,
    APP_MODE: 'local',
    NEXT_PUBLIC_APP_MODE: 'local',
    DATABASE_URL: process.env.LOCAL_DATABASE_URL ?? 'file:./dev.db',
};

function run(args: string[]) {
    return new Promise<void>((resolve, reject) => {
        const child = spawn(pnpm, args, {
            stdio: 'inherit',
            env,
            shell: process.platform === 'win32',
        });
        child.on('error', reject);
        child.on('exit', code => code === 0
            ? resolve()
            : reject(new Error(`${args.join(' ')} exited with code ${code}`)));
    });
}

await run(['exec', 'prisma', 'generate', '--schema', 'prisma/local.schema.prisma']);
await run(['exec', 'prisma', 'db', 'push', '--schema', 'prisma/local.schema.prisma']);
await run(['exec', 'next', 'dev', '--turbopack', ...process.argv.slice(2)]);
