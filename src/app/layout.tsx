import type { Metadata, Viewport } from "next";
import { Barlow_Condensed, Bebas_Neue, DM_Mono, Geist, Geist_Mono, Manrope } from "next/font/google";
import { ClerkProvider } from "@clerk/nextjs";
import { dark } from "@clerk/themes";
import { Analytics } from "@vercel/analytics/next";
import { Providers } from "@/components/providers";
import { SiteHeader } from "@/components/site/site-header";
import { SiteFooter } from "@/components/site/site-footer";
import "./globals.css";
import "./site.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const tableSans = Manrope({
  variable: "--font-table-sans",
  subsets: ["latin"],
  weight: ["700"],
});

const tableMono = DM_Mono({
  variable: "--font-table-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
});

const barlowCondensed = Barlow_Condensed({
  variable: "--font-landing-display",
  subsets: ["latin"],
  weight: ["700", "800", "900"],
  style: ["normal", "italic"],
});

const bebasNeue = Bebas_Neue({
  variable: "--font-brand",
  subsets: ["latin"],
  weight: "400",
});

function publicSupabaseOrigin(): string | null {
  try {
    return process.env.NEXT_PUBLIC_SUPABASE_URL
      ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin
      : null;
  } catch {
    return null;
  }
}

export const metadata: Metadata = {
  title: "Short Side NRL",
  description: "NRL player and team statistics dashboard",
  openGraph: {
    title: "Short Side NRL",
    description: "NRL player and team statistics dashboard",
    url: "https://shortsidenrl.com",
    siteName: "Short Side NRL",
  },
  twitter: {
    card: "summary",
    title: "Short Side NRL",
    description: "NRL player and team statistics dashboard",
  },
  icons: {
    icon: "/app-icon.svg",
    shortcut: "/app-icon.svg",
    apple: [
      {
        url: "/apple-icon",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
};

export const viewport: Viewport = { themeColor: "#0b1a3f" };

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const supabaseOrigin = publicSupabaseOrigin();

  return (
    <ClerkProvider appearance={{ baseTheme: dark, variables: { colorPrimary: "#00f58a", colorBackground: "#11203d", colorText: "#f5f7ff", colorTextSecondary: "#9aa4bf", colorInputBackground: "#0e1b34", borderRadius: "0.5rem" } }}>
      <html lang="en" className={`${geistSans.variable} ${geistMono.variable} ${barlowCondensed.variable} ${bebasNeue.variable} ${tableSans.variable} ${tableMono.variable}`}>
        {supabaseOrigin ? (
          <head>
            <link rel="dns-prefetch" href={supabaseOrigin} />
            <link rel="preconnect" href={supabaseOrigin} />
          </head>
        ) : null}
        <body
          className="antialiased"
        >
          <Providers>
            <SiteHeader />
            {children}
            <SiteFooter />
          </Providers>
          <Analytics />
        </body>
      </html>
    </ClerkProvider>
  );
}
