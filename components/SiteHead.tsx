import Head from 'next/head';
import { isPlayPage } from '@/lib/routes';

const TITLE = 'Inscrybe';
const DESCRIPTION = 'A web fangame for playing Inscryption with friends, or by yourself against bots.';

/** Default head tags for every page. A page overrides one by rendering its own `<Head>` tag with the same `key`. */
export function SiteHead({ pathname }: { pathname: string }) {
    return <Head>
        <title key="title">{TITLE}</title>
        <meta key="description" name="description" content={DESCRIPTION} />
        {isPlayPage(pathname) && <meta key="robots" name="robots" content="noindex" />}
    </Head>;
}
