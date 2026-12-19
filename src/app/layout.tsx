import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Derma Redefined • Glass Attendance OS',
  description: 'Sheets-free standalone attendance, checklist & HR operations portal',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
