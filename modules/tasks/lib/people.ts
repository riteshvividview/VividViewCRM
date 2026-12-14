const plain = (s: string) => s.normalize("NFKD").replace(/[^\p{L}\p{N} ]/gu, "").toLowerCase().trim();

/** How well a name fits what was typed: 0 starts with it, 1 another word starts with it, 2 contains it, -1 not at all. */
function rank(name: string, q: string): number {
  const n = plain(name);
  return n.startsWith(q) ? 0 : n.includes(` ${q}`) ? 1 : n.includes(q) ? 2 : -1;
}

/** People whose name fits what was typed, the closest match first. */
export function matchPeople<T extends { full_name: string }>(people: T[], typed: string): T[] {
  const q = plain(typed);
  if (!q) return people;
  return people.map((p) => ({ p, r: rank(p.full_name, q) })).filter((x) => x.r >= 0).sort((a, b) => a.r - b.r).map((x) => x.p);
}
