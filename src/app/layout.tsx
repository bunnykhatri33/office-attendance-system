import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Attendance & Operations Portal',
  description:
    'Multi-Tenant Attendance, Leave, Room Checklist & Payroll Operations Portal',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Attendance Portal',
  },
  icons: {
    icon: [{ url: '/icons/saas-logo.svg', type: 'image/svg+xml' }],
    apple: [{ url: '/icons/saas-logo.svg', type: 'image/svg+xml' }],
  },
};

export const viewport: Viewport = {
  themeColor: '#4f46e5',
  viewportFit: 'cover',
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
