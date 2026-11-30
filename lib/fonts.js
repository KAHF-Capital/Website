import { Fraunces, IBM_Plex_Mono, Outfit } from 'next/font/google';

export const display = Fraunces({
  subsets: ['latin'],
  display: 'swap',
  style: ['normal', 'italic'],
  variable: '--font-display'
});

export const sans = Outfit({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-sans'
});

export const mono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  display: 'swap',
  variable: '--font-mono'
});
