import type { Metadata } from "next";
import { Inter, Poppins } from "next/font/google";
import "./globals.css";
import "@fortawesome/fontawesome-svg-core/styles.css";
import { config as faConfig } from "@fortawesome/fontawesome-svg-core";

// Font Awesome CSS is imported above, so stop it injecting styles at runtime (avoids icon flash).
faConfig.autoAddCss = false;
import { ThemeProvider } from "@/components/shared/theme-provider";
import { ThemeAccentProvider } from "@/components/shared/theme-accent-provider";
import { Toaster } from "sonner";
import { SpeedInsights } from "@vercel/speed-insights/next";

const poppins = Poppins({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-poppins", display: "swap" });
// HRMS reads in Inter (see globals.css); the other apps stay in Poppins.
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: "Vivid View CRM",
  description: "Modern CRM for high-performing sales teams",
  // Made from public/vividview-logo-favicon.avif (square, and in formats every browser shows).
  icons: {
    icon: [{ url: "/favicon.ico?v=2", sizes: "16x16 32x32 48x48" }, { url: "/favicon-192.png?v=2", type: "image/png", sizes: "192x192" }],
    apple: "/apple-touch-icon.png?v=2",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${poppins.variable} ${inter.variable} ${poppins.className}`} suppressHydrationWarning>
        <ThemeProvider attribute="class" defaultTheme="light" enableSystem>
          <ThemeAccentProvider />
          {children}
          <Toaster position="bottom-right" richColors />
        </ThemeProvider>
        {/* Real page-load timings from people using the app (Vercel → Speed Insights). */}
        <SpeedInsights />
      </body>
    </html>
  );
}
