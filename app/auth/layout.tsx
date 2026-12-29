import Image from "next/image";
import Link from "next/link";

/** Sign-in pages: brand at the top, the card centred, everything inside one screen (no scrolling). */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-gradient-to-br from-slate-50 via-white to-purple-50/30 px-4 py-6 dark:from-slate-950 dark:via-slate-900 dark:to-purple-950/20">
      <div className="mb-5">
        <Image src="/vivi-logo-dark-tagline.png" alt="ViVi: everything at Vivid, in one view" width={192} height={112} className="h-[84px] w-auto dark:hidden" priority />
        <Image src="/vivi-logo-light-tagline.png" alt="ViVi: everything at Vivid, in one view" width={192} height={112} className="h-[84px] w-auto hidden dark:block" priority />
      </div>
      <div className="w-full max-w-[400px]">{children}</div>
      <Link href="/privacy" className="mt-5 text-xs text-muted-foreground transition-colors hover:text-foreground">Privacy policy</Link>
    </div>
  );
}
