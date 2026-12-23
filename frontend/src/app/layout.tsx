import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'LuxDrive Dispatch',
  description: 'Real-time chauffeur GPS tracking and fleet dispatch.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased bg-[#f8f9fa] text-zinc-900 selection:bg-zinc-900 selection:text-white">
        {children}
      </body>
    </html>
  );
}
