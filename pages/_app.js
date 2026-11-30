import { useEffect } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import '../src/index.css';
import { AuthProvider } from '../src/context/AuthContext';
import { initAnalytics, captureReferral, track } from '../lib/analytics';
import { display, mono, sans } from '../lib/fonts';
import { useSpotPointer } from '../src/components/useStagePointer';

function SpotPointer() {
  useSpotPointer();
  return null;
}

export default function App({ Component, pageProps }) {
  const router = useRouter();

  useEffect(() => {
    initAnalytics();
    captureReferral();
  }, []);

  useEffect(() => {
    const handleRouteChange = (url) => {
      track('page_view', { url });
    };
    router.events.on('routeChangeComplete', handleRouteChange);
    return () => router.events.off('routeChangeComplete', handleRouteChange);
  }, [router.events]);

  return (
    <AuthProvider>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=5" />
        <meta name="theme-color" content="#141613" />
        <link rel="icon" href="/favicon.ico" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
      </Head>
      <style jsx global>{`
        :root {
          --font-display: ${display.style.fontFamily};
          --font-sans: ${sans.style.fontFamily};
          --font-mono: ${mono.style.fontFamily};
        }
      `}</style>
      <div className={`${display.variable} ${sans.variable} ${mono.variable} font-sans`}>
        <SpotPointer />
        <Component {...pageProps} />
      </div>
    </AuthProvider>
  );
}
