import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

const geistSans = localFont({
  src: "./fonts/GeistVF.woff",
  variable: "--font-geist-sans",
  weight: "100 900",
});
const geistMono = localFont({
  src: "./fonts/GeistMonoVF.woff",
  variable: "--font-geist-mono",
  weight: "100 900",
});

export const metadata: Metadata = {
  title: "Campus Marketplace",
  description: "Buy, sell, and chat with classmates",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${geistSans.variable} ${geistMono.variable}`}>
        <nav className="top-nav">
          <div className="top-nav__brand">Campus Marketplace</div>
          <div className="top-nav__links">
            <a href="/">Browse</a>
            <a href="/chats">Chats</a>
          </div>
        </nav>
        <main className="main-shell">
          {children}
        </main>
      </body>
    </html>
  );
}
