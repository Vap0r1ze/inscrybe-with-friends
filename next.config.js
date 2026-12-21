/** @type {import('next').NextConfig} */
const nextConfig = {
    images: {
        domains: ['cdn.discordapp.com'],
    },
    reactStrictMode: true,

    // Next starts a helper process to check dynamic routes. On Windows it crashes
    // once the console that started the server is gone, and Next restarts it forever.
    experimental: process.env.APP_MODE === 'local' ? { workerThreads: true } : {},

    // Keep preview deployments (like the dev domain) out of search engines.
    async headers() {
        if (process.env.VERCEL_ENV === 'production') return [];
        return [{
            source: '/:path*',
            headers: [{ key: 'X-Robots-Tag', value: 'noindex' }],
        }];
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
};

module.exports = nextConfig;
