/** Sorting for staff lists: by employee ID (natural, so VV-9 < VV-10), name, or joining date. */
export type SortKey = "id_asc" | "id_desc" | "name_asc" | "name_desc" | "joined_new" | "joined_old";

export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "id_asc", label: "ID: low to high" },
  { value: "id_desc", label: "ID: high to low" },
  { value: "name_asc", label: "Name: A to Z" },
  { value: "name_desc", label: "Name: Z to A" },
  { value: "joined_new", label: "Joined: newest first" },
  { value: "joined_old", label: "Joined: oldest first" },
];

type Get<T> = { code: (r: T) => string | null | undefined; name: (r: T) => string | null | undefined; joined?: (r: T) => string | null | undefined };

const text = (a?: string | null, b?: string | null) =>
  (a ?? "").localeCompare(b ?? "", "en", { numeric: true, sensitivity: "base" });

/** Returns a sorted copy. Records with no value go last. */
export function sortPeople<T>(rows: T[], key: SortKey, get: Get<T>): T[] {
  const out = [...rows];
  const last = (v?: string | null) => (v ? 0 : 1);
  out.sort((a, b) => {
    switch (key) {
      case "id_asc": return last(get.code(a)) - last(get.code(b)) || text(get.code(a), get.code(b));
      case "id_desc": return last(get.code(a)) - last(get.code(b)) || text(get.code(b), get.code(a));
      case "name_asc": return text(get.name(a), get.name(b));
      case "name_desc": return text(get.name(b), get.name(a));
      case "joined_new": return last(get.joined?.(a)) - last(get.joined?.(b)) || text(get.joined?.(b), get.joined?.(a));
      case "joined_old": return last(get.joined?.(a)) - last(get.joined?.(b)) || text(get.joined?.(a), get.joined?.(b));
    }
  });
  return out;
}
