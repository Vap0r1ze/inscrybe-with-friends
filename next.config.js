const { PHASE_DEVELOPMENT_SERVER } = require('next/constants');

/** @type {(phase: string) => import('next').NextConfig} */
const nextConfig = phase => ({
    images: {
        domains: ['cdn.discordapp.com'],
    },
    reactStrictMode: true,
    env: {
        // Google sign-in is offered once its keys are set. Decided at build time, so a deployment made before that has to be redone
        NEXT_PUBLIC_GOOGLE_SIGN_IN: process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET ? 'true' : '',
    },

    // Next starts a helper process to check dynamic routes. On Windows it crashes
    // once the console that started the server is gone, and Next restarts it forever.
    // Only for the dev server: `next build` can't pass the webpack config to worker threads.
    experimental: process.env.APP_MODE === 'local' && phase === PHASE_DEVELOPMENT_SERVER
        ? { workerThreads: true }
        : {},

    // Keep preview deployments (like the dev domain) out of search engines.
    async headers() {
        if (process.env.VERCEL_ENV === 'production') return [];
        return [{
            source: '/:path*',
            headers: [{ key: 'X-Robots-Tag', value: 'noindex' }],
        }];
    },

    async rewrites() {
        return [{ source: '/manifest.webmanifest', destination: '/api/manifest' }];
    },

    transpilePackages: ['next-auth'],
    webpack: (config, { isServer }) => {
        config.module.rules.push({
            test: /\.lua$/,
            use: 'raw-loader',
        });

        if (isServer) {
            config.devtool = 'source-map';
        }

        return config;
    },
    turbopack: {
        rules: {
            '*.lua': {
                loaders: ['raw-loader'],
                as: '*.js',
            },
        },
    },
});

module.exports = nextConfig;
