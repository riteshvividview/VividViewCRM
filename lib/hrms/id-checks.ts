/** Free offline checks for Indian ID numbers (no outside service). */

const D = [[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],[5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]];
const P = [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]];

/** 12 digits, not starting with 0 or 1, and the last digit is the Verhoeff check digit (as UIDAI issues them). */
export function aadhaarOk(raw: string): boolean {
  const n = String(raw ?? "").replace(/\s/g, "");
  if (!/^[2-9]\d{11}$/.test(n)) return false;
  let c = 0;
  n.split("").reverse().forEach((d, i) => { c = D[c][P[i % 8][Number(d)]]; });
  return c === 0;
}

/** ABCDE1234F, with P as the 4th letter (a person's PAN, not a company's). */
export function panOk(raw: string): boolean {
  return /^[A-Z]{3}P[A-Z]\d{4}[A-Z]$/.test(String(raw ?? "").replace(/\s/g, "").toUpperCase());
}
