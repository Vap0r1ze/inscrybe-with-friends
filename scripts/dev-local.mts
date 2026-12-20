import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
const env = {
    ...process.env,
    APP_MODE: 'local',
    NEXT_PUBLIC_APP_MODE: 'local',
    DATABASE_URL: process.env.LOCAL_DATABASE_URL ?? 'file:./dev.db',
};

function writeLocalSchema() {
    const schema = readFileSync('prisma/schema.prisma', 'utf8');
    const provider = /provider\s*=\s*"postgresql"/g;
    const matches = schema.match(provider)?.length ?? 0;
    if (matches !== 1) {
        throw new Error(`Expected one postgresql provider in prisma/schema.prisma, found ${matches}`);
    }
    const header = '// Generated from schema.prisma by scripts/dev-local.mts. Do not edit.\n\n';
    writeFileSync('prisma/local.schema.prisma', header + schema.replace(provider, 'provider     = "sqlite"'));
}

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

writeLocalSchema();
await run(['exec', 'prisma', 'generate', '--schema', 'prisma/local.schema.prisma']);
await run(['exec', 'prisma', 'db', 'push', '--schema', 'prisma/local.schema.prisma']);
await run(['exec', 'next', 'dev', '--turbopack', ...process.argv.slice(2)]);
