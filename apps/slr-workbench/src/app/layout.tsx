import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'SLR Workbench v2',
  description:
    'Local systematic literature review workbench with frozen protocols and reproducible PRISMA reporting.',
};

export default function RootLayout({
  children,
}: {
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <html lang="en" data-theme="light">
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
