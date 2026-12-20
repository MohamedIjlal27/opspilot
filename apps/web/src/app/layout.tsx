import './globals.css';
import type { ReactNode } from 'react';
import { Shell } from '../components/shell';

export const metadata = { title: 'OpsPilot · Meridian Bank' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900">
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
