import Head from 'next/head';
import { isPlayPage, pageNames } from '@/lib/routes';

const SITE_URL = 'https://inscrybe.vap.dev';
const TITLE = 'Inscrybe';
const DESCRIPTION = 'A web fangame for playing Inscryption with friends, or by yourself against bots.';

// The site name for search results. Only on the home page, where Google reads it
const STRUCTURED_DATA = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: TITLE,
    alternateName: ['Inscrybe w/ Friends', 'inscrybe.vap.dev'],
    url: `${SITE_URL}/`,
};

/** Default head tags for every page. A page overrides one by rendering its own `<Head>` tag with the same `key`. */
export function SiteHead({ pathname }: { pathname: string }) {
    const name = pageNames[pathname];
    return <Head>
        <title key="title">{name ? `${name} · ${TITLE}` : TITLE}</title>
        <meta key="description" name="description" content={DESCRIPTION} />
        {isPlayPage(pathname) && <meta key="robots" name="robots" content="noindex" />}
        {pathname === '/' && <script
            key="structured-data"
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: JSON.stringify(STRUCTURED_DATA) }}
        />}
    </Head>;
}

/** Names the current page in the browser tab. */
export function PageTitle({ name }: { name: string }) {
    return <Head>
        <title key="title">{`${name} · ${TITLE}`}</title>
    </Head>;
}
