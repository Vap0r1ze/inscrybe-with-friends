import { logVisit } from '@/server/visits';
import NextDocument, { DocumentContext, Head, Html, Main, NextScript } from 'next/document';

export default class Document extends NextDocument {
    // Runs when a page is opened, but not when moving between pages of the site
    static async getInitialProps(ctx: DocumentContext) {
        if (ctx.req && !ctx.err && ctx.res?.statusCode === 200) logVisit(ctx.req);
        return await NextDocument.getInitialProps(ctx);
    }

    render() {
        return (
            <Html lang="en">
                <Head>
                    <link rel="icon" href="/icon-squircle.png" sizes="any" />
                    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
                    <link rel="manifest" href="/manifest.webmanifest" />
                    <meta name="theme-color" content="#000000" />
                    <link rel="preload" href="/fonts/Marksman.woff" as="font" type="font/woff" crossOrigin="anonymous"/>
                </Head>
                <body>
                    <Main />
                    <NextScript />
                </body>
            </Html>
        );
    }
}
