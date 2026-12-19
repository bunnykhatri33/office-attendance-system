import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Derma Redefined — Attendance & Operations Portal',
  description:
    'Derma Redefined by Dr. Sampurna — Attendance, Leave, Room Checklist & Payroll Operations Portal',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased">{children}</body>
    </html>
  );
}
