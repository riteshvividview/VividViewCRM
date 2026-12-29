import Image from "next/image";
import { cn } from "@/lib/utils";

export function AuthLogo({ className }: { className?: string }) {
  return (
    <div className={cn("flex flex-col items-center gap-3", className)}>
      <Image src="/vivi-logo-dark-tagline.png" alt="ViVi: everything at Vivid, in one view" width={206} height={120} className="h-[96px] w-auto dark:hidden" priority />
      <Image src="/vivi-logo-light-tagline.png" alt="ViVi: everything at Vivid, in one view" width={206} height={120} className="h-[96px] w-auto hidden dark:block" priority />
    </div>
  );
}
