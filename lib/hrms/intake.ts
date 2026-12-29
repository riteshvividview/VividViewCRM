import { aadhaarOk, panOk } from "@/lib/hrms/id-checks";
export type Answers = Record<string, string>;
type Field = [string, string, string?, boolean?];
export const groups: [string, Field[]][] = [
  [
    "Personal details",
    [
      ["full_name", "Full name as on PAN"],
      ["phone", "Mobile number", "tel"],
      ["date_of_birth", "Date of birth", "date"],
      ["gender", "Gender", "male|female|other"],
      ["blood_group", "Blood group", "A+|A-|B+|B-|AB+|AB-|O+|O-"],
      [
        "marital_status",
        "Marital status",
        "single|married|divorced|widowed",
      ],
      ["current_address", "Current address"],
      [
        "permanent_address",
        "Permanent address (leave blank if same)",
        "text",
        true,
      ],
    ],
  ],
  [
    "Emergency contact",
    [
      ["emergency_contact_name", "Contact name"],
      ["emergency_contact_phone", "Contact phone", "tel"],
      ["emergency_contact_relation", "Relationship"],
    ],
  ],
  [
    "Identity & payroll",
    [
      ["pan_number", "PAN"],
      ["aadhaar_number", "Aadhaar number (12 digits)"],
      ["uan_number", "UAN if issued", "text", true],
      ["bank_name", "Bank name"],
      ["bank_account_number", "Account number"],
      ["bank_ifsc", "IFSC"],
    ],
  ],
  [
    "Education & experience (leave the job fields empty if this is your first job)",
    [
      ["qualification", "Highest qualification"],
      ["institution", "College or institution"],
      ["company_name", "Most recent employer (if any)", "text", true],
      ["previous_role", "Previous designation", "text", true],
      ["start_date", "Employment start", "date", true],
      ["end_date", "Last working day (can be in the next few weeks)", "date", true],
    ],
  ],
];
export function validate(a: Answers) {
  for (const [, fields] of groups)
    for (const [k, label, type, optional] of fields) {
      const v = a[k];
      if (!v && optional) continue;
      if (!v || v.length > (k.includes("address") ? 500 : 120))
        return "Check " + label;
      if (type?.includes("|") && !type.split("|").includes(v))
        return "Check " + label;
      if (type === "tel" && !/^\+?\d{8,15}$/.test(v.replace(/[ ()-]/g, "")))
        return "Check " + label;
      if (
        type === "date" &&
        (!/^\d{4}-\d\d-\d\d$/.test(v) ||
          isNaN(Date.parse(v)) ||
          new Date(v).toISOString().slice(0, 10) !== v ||
          v < "1900-01-01" ||
          // The last working day at a previous job can still be ahead (serving notice), up to a year.
          Date.parse(v) > Date.now() + (k === "end_date" ? 366 * 86400000 : 0))
      )
        return "Check " + label;
    }
  if (!panOk(a.pan_number)) return "Check your PAN: it should look like ABCPE1234F (the 4th letter is P for a person)";
  if (!aadhaarOk(a.aadhaar_number))
    return "Enter your full 12-digit Aadhaar number";
  if (a.uan_number && !/^\d{12}$/.test(a.uan_number)) return "Check your UAN";
  if (!/^\d{6,20}$/.test(a.bank_account_number))
    return "Check your account number";
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(a.bank_ifsc)) return "Check your IFSC";
  if (!!a.qualification !== !!a.institution)
    return "Enter both qualification and institution";
  if (
    !!a.company_name !== !!a.previous_role ||
    ((a.start_date || a.end_date) && !a.company_name)
  )
    return "Enter both employer and designation";
  if (a.end_date && a.start_date > a.end_date)
    return "Check your employment dates";
  return "";
}
export function readAnswers(form: FormData) {
  const a: Answers = {};
  for (const [, fields] of groups)
    for (const [key] of fields) a[key] = String(form.get(key) ?? "").trim();
  a.pan_number = a.pan_number.toUpperCase();
  a.aadhaar_number = (a.aadhaar_number || "").replace(/[\s-]/g, "");
  a.bank_ifsc = a.bank_ifsc.toUpperCase();
  a.permanent_address ||= a.current_address;
  return a;
}

/** Identity documents: PAN and full Aadhaar. A PDF in the front slot may hold both sides; images need front and back. */
export const DOC_SLOTS = ["PAN front", "PAN back", "Aadhaar front", "Aadhaar back"] as const;
export function checkDocs(kinds: Record<string, string>): string {
  for (const card of ["PAN", "Aadhaar"]) {
    const front = kinds[card + " front"], back = kinds[card + " back"];
    if (!front && !back) return `Upload your ${card} card.`;
    if (front === "application/pdf" || back === "application/pdf") continue;
    if (!front || !back) return `Upload both the front and back of your ${card} card, or one PDF with both sides.`;
  }
  return "";
}

/** Work email only: "vividview" must appear in it, e.g. rahul@thevividview.in or rahul.thevividview@gmail.com. */
export const isWorkEmail = (email: string) => /vivid[._-]?view/i.test(email.trim());
export const WORK_EMAIL_RULE = 'Use your Vivid View work email. It must contain "vividview", for example rahul@thevividview.in or rahul.thevividview@gmail.com.';

/** File types accepted for identity documents, and the most a file can be (it goes straight to storage). */
export const DOC_TYPES: Record<string, string> = {
  "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif",
};
export const DOC_MAX_BYTES = 25 * 1024 * 1024;
/** File type from its first bytes, so a renamed file can't pass as another type. */
export function sniffType(b: Uint8Array): string | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b[0] === 0x89 && ascii(1, 4) === "PNG") return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (ascii(0, 5) === "%PDF-") return "application/pdf";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (ascii(4, 8) === "ftyp") { const brand = ascii(8, 12); if (/^(heic|heix|hevc|heim|heis)$/.test(brand)) return "image/heic"; if (/^(mif1|msf1|heif)$/.test(brand)) return "image/heif"; }
  return null;
}
/** Slot name as a file name: "PAN front" -> "pan-front". */
export const slotFile = (slot: string) => slot.toLowerCase().replace(/\s+/g, "-");
