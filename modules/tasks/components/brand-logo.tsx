"use client";

import { useState } from "react";
import { Tag } from "@/components/shared/fa-icons";

/** A brand's logo, or the tag icon on the brand colour while it has none. */
export function BrandLogo({ brand }: { brand: { id: string; name: string; color: string | null; logo?: string | null } }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (brand.logo && failed !== brand.logo) {
    return (
      <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-white p-0.5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/api/tasks/projects/${brand.id}/logo?v=${brand.logo}`} alt={`${brand.name} logo`} className="h-full w-full object-contain" onError={() => setFailed(brand.logo!)} />
      </span>
    );
  }
  return (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white" style={{ backgroundColor: brand.color ?? "#6366f1" }}>
      <Tag className="h-5 w-5" />
    </span>
  );
}
