import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Issue Estimator - AI-Powered GitHub Issue Analysis",
  description: "Turn any GitHub repository into an estimated task cost CSV for its issues. Analyze complexity using AI and download insights.",
  icons: {
    icon: "/icon.svg",
  },
  openGraph: {
    title: "Issue Estimator - AI-Powered GitHub Issue Analysis",
    description: "Turn any GitHub repository into an estimated task cost CSV for its issues.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Issue Estimator - AI-Powered GitHub Issue Analysis",
    description: "Turn any GitHub repository into an estimated task cost CSV for its issues.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
        suppressHydrationWarning
      >
        {children}
      </body>
    </html>
  );
}
