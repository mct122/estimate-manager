import type { Metadata } from 'next';
import Link from 'next/link';
import './globals.css';

export const metadata: Metadata = {
  title: '見積書ジェネレーター',
  description: '社内見積書ジェネレーター',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ja">
      <body>
        <header className="app-header no-print">
          <Link href="/">見積書ジェネレーター</Link>
        </header>
        {children}
      </body>
    </html>
  );
}
