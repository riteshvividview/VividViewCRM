import type { Metadata } from "next";
import { Poppins } from "next/font/google";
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

export const metadata: Metadata = {
  title: "ViVi",
  applicationName: "ViVi",
  description: "Modern CRM for high-performing sales teams",
  // The light ViVi logo on the brand green, so it shows on light and dark browser tabs.
  icons: {
    icon: [{ url: "/favicon.ico?v=4", sizes: "16x16 32x32 48x48" }, { url: "/favicon-192.png?v=4", type: "image/png", sizes: "192x192" }],
    apple: "/apple-touch-icon.png?v=4",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${poppins.variable} ${poppins.className}`} suppressHydrationWarning>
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
