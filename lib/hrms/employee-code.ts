/** Employee IDs run VV-001, VV-002, ... in joining order. A new person gets the next number after the highest VV one. */
export const CODE_PREFIX = "VV-";

export function nextEmployeeCode(codes: (string | null | undefined)[]): string {
  let max = 0;
  for (const c of codes) {
    const m = /^VV-(\d+)$/i.exec((c ?? "").trim());
    if (m) max = Math.max(max, Number(m[1]));
  }
  return CODE_PREFIX + String(max + 1).padStart(3, "0");
}
