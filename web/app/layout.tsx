import type { Metadata } from "next";
import { Caprasimo, Figtree } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";

const caprasimo = Caprasimo({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-caprasimo",
  display: "swap",
});

const figtree = Figtree({
  subsets: ["latin"],
  weight: ["400", "600", "700"],
  variable: "--font-figtree",
  display: "swap",
});

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://leet-geek.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "LeetGeek — Auto-Commit LeetCode, GFG, CodeChef & Codeforces to GitHub",
    template: "%s | LeetGeek",
  },
  description:
    "LeetGeek is a free Chrome, Edge, and Brave extension that automatically commits accepted LeetCode, GeeksforGeeks, CodeChef, Codeforces, and HackerRank solutions to GitHub with AI revision notes and smart hints.",
  keywords: [
    "LeetGeek",
    "leetgeek",
    "Leet Geek",
    "LeetCode to GitHub",
    "LeetCode GitHub sync",
    "GeeksforGeeks to GitHub",
    "CodeChef to GitHub",
    "Codeforces to GitHub",
    "HackerRank to GitHub",
    "auto commit solutions to GitHub",
    "AI revision notes coding",
    "DSA GitHub tracker",
  ],
  applicationName: "LeetGeek",
  authors: [{ name: "LeetGeek" }],
  creator: "LeetGeek",
  publisher: "LeetGeek",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: SITE_URL,
    siteName: "LeetGeek",
    title: "LeetGeek — Your coding solutions, committed for you.",
    description:
      "Automatically push accepted LeetCode, GeeksforGeeks, CodeChef, Codeforces, and HackerRank solutions to GitHub — with AI revision notes and instant hints.",
  },
  twitter: {
    card: "summary_large_image",
    title: "LeetGeek — Auto-Commit Coding Solutions to GitHub",
    description:
      "Sync LeetCode, GeeksforGeeks, CodeChef, Codeforces & HackerRank submissions to GitHub with AI revision notes and smart hints.",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  verification: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION
    ? { google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION }
    : undefined,
};

// Apply the saved theme before first paint to avoid a flash.
const themeScript = `(function(){try{var t=localStorage.getItem("lg-theme")||"light";document.documentElement.setAttribute("data-theme",t);}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className={`${caprasimo.variable} ${figtree.variable}`}>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
