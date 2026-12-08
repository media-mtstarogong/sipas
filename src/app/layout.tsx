import type { Metadata } from 'next';
import { Geist_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';

const plusJakarta = Plus_Jakarta_Sans({
  variable: '--font-plus-jakarta',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: {
    default: 'SIPAS — Sistem Informasi Presensi Siswa | MTs Muhammadiyah Tarogong',
    template: '%s | SIPAS MTs Muhammadiyah Tarogong',
  },
  description:
    'Sistem Informasi Presensi Siswa berbasis web untuk pencatatan, pemantauan, dan pelaporan kehadiran siswa MTs Muhammadiyah Tarogong.',
  icons: {
    icon: '/images/logo-mts.png',
    apple: '/images/logo-mts.png',
  },
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html
      lang="id"
      className={`${plusJakarta.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-slate-50 text-slate-900 flex flex-col">
        {children}
      </body>
    </html>
  );
}
