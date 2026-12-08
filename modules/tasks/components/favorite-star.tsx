"use client";

import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faStar } from "@fortawesome/free-solid-svg-icons";
import { faStar as faStarEmpty } from "@fortawesome/free-regular-svg-icons";
import { useFavoriteBrands } from "../lib/favorite-brands";
import { cn } from "@/lib/utils";

/** Star that adds a brand to the person's own favorites or takes it off, in their accent colour. */
export function FavoriteStar({ id, name, className }: { id: string; name: string; className?: string }) {
  const { isFavorite, toggle } = useFavoriteBrands();
  const on = isFavorite(id);
  return (
    <button type="button" aria-pressed={on} aria-label={on ? `Remove ${name} from favorites` : `Add ${name} to favorites`} title={on ? "Remove from favorites" : "Add to favorites"}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggle(id); }}
      className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors hover:text-primary", on ? "text-primary" : "text-muted-foreground/50", className)}>
      <FontAwesomeIcon icon={on ? faStar : faStarEmpty} className="h-3.5 w-3.5" />
    </button>
  );
}
