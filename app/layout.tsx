import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Tumor Detection Voting App',
  description: 'Upload medical images, run YOLO ensemble inference, and manage history.',
  icons: {
    icon: '/favicon.ico',           
    shortcut: '/favicon.ico',       
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
