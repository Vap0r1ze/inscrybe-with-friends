import Head from 'next/head';
import { SITE_URL } from '@/lib/constants';
import { isPlayPage, pageNames } from '@/lib/routes';
import type { ChallengePreview } from '@/server/challenge-preview';

const TITLE = 'Inscrybe';
const HOME_TITLE = `${TITLE}: play multiplayer Inscryption`;
const DESCRIPTION = 'A web fangame for playing Inscryption with friends, or by yourself against bots.';
// Only the home page mentions Inscryption
const PAGE_DESCRIPTION = 'Play Inscrybe with friends, or by yourself against bots.';

// Tells search engines the site's name and that it is a game. Only on the home page, where Google reads it
const STRUCTURED_DATA = {
    '@context': 'https://schema.org',
    '@graph': [
        {
            '@type': 'WebSite',
            name: TITLE,
            alternateName: ['Inscrybe w/ Friends', 'inscrybe.vap.dev'],
            url: `${SITE_URL}/`,
        },
        {
            '@type': ['VideoGame', 'WebApplication'],
            name: TITLE,
            description: DESCRIPTION,
            url: `${SITE_URL}/`,
            image: `${SITE_URL}/icon-squircle-480.png`,
            applicationCategory: 'GameApplication',
            operatingSystem: 'Any',
            gamePlatform: 'Web browser',
            genre: 'Card game',
            playMode: ['MultiPlayer', 'SinglePlayer'],
            isAccessibleForFree: true,
            offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' },
        },
    ],
};

// Previews need full image addresses. Per-deployment Vercel addresses can be private, so use the lasting ones.
const host = process.env.NEXT_PUBLIC_VERCEL_ENV === 'production'
    ? process.env.NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL
    : process.env.NEXT_PUBLIC_VERCEL_BRANCH_URL;
const PREVIEW_URL = host ? `https://${host}` : 'http://localhost:3000';

/** What chat apps like Discord show under a link to this page. */
function linkPreview(description: string, challenge?: ChallengePreview | null) {
    const site = { image: '/previews/site.png', width: 1396, height: 733, alt: 'A game of Inscrybe' };
    if (challenge?.status === 'open') return {
        title: `${challenge.from} challenges ${challenge.to ?? 'you'}!`,
        description: challenge.to ? 'Open the link to accept the rematch, or to watch.' : 'Pick a deck and accept to play Inscrybe in your browser.',
        siteName: TITLE,
        image: `/api/challenge-preview/${challenge.code}`,
        width: 1200,
        height: 630,
        alt: `${challenge.from}'s card facing an empty slot`,
    };
    if (challenge?.status === 'started') return {
        ...site,
        title: challenge.players.join(' vs '),
        description: 'This game has started. Open the link to watch.',
        siteName: TITLE,
    };
    return { ...site, title: TITLE, description, siteName: null };
}

/** Default head tags for every page. A page overrides one by rendering its own `<Head>` tag with the same `key`. */
export function SiteHead({ pathname, challenge }: { pathname: string, challenge?: ChallengePreview | null }) {
    const description = pathname === '/' ? DESCRIPTION : PAGE_DESCRIPTION;
    const preview = linkPreview(description, challenge);
    const name = pageNames[pathname];
    const defaultTitle = pathname === '/' ? HOME_TITLE : TITLE;
    return <Head>
        <title key="title">{name ? `${name} · ${TITLE}` : defaultTitle}</title>
        <meta key="description" name="description" content={description} />
        {isPlayPage(pathname) && <meta key="robots" name="robots" content="noindex" />}
        <meta key="og:type" property="og:type" content="website" />
        {preview.siteName && <meta key="og:site_name" property="og:site_name" content={preview.siteName} />}
        <meta key="og:title" property="og:title" content={preview.title} />
        <meta key="og:description" property="og:description" content={preview.description} />
        <meta key="og:image" property="og:image" content={PREVIEW_URL + preview.image} />
        <meta key="og:image:width" property="og:image:width" content={`${preview.width}`} />
        <meta key="og:image:height" property="og:image:height" content={`${preview.height}`} />
        <meta key="og:image:alt" property="og:image:alt" content={preview.alt} />
        <meta key="twitter:card" name="twitter:card" content="summary_large_image" />
        {pathname === '/' && <link key="canonical" rel="canonical" href={`${SITE_URL}/`} />}
        {pathname === '/' && <script
            key="structured-data"
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: JSON.stringify(STRUCTURED_DATA) }}
        />}
    </Head>;
}

/** Names the current page in the browser tab. */
export function PageTitle({ name, status }: { name: string, status?: string | false }) {
    return <Head>
        <title key="title">{status ? `${status} · ${name}` : `${name} · ${TITLE}`}</title>
    </Head>;
}
