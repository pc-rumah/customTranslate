import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'LinguaBridge — Multi-API Web Translator',
  description:
    'A clean, DeepL-inspired web translator powered by external APIs including MyMemory, LibreTranslate, DeepL, Google Translate, OpenAI, Gemini, and custom OpenAI-compatible endpoints.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="font-[family-name:var(--font-inter)] min-h-screen antialiased">
        {children}
      </body>
    </html>
  );
}
