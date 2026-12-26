export type Answers = Record<string, string>;
type Field = [string, string, string?, boolean?];
export const groups: [string, Field[]][] = [
  [
    "Personal details",
    [
      ["full_name", "Full name as on PAN"],
      ["phone", "Mobile number", "tel"],
      ["date_of_birth", "Date of birth", "date"],
      ["gender", "Gender", "male|female|other", true],
      ["blood_group", "Blood group", "A+|A-|B+|B-|AB+|AB-|O+|O-", true],
      [
        "marital_status",
        "Marital status",
        "single|married|divorced|widowed",
        true,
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
      ["aadhaar_number", "Last four digits of Aadhaar"],
      ["uan_number", "UAN if issued", "text", true],
      ["bank_name", "Bank name"],
      ["bank_account_number", "Account number"],
      ["bank_ifsc", "IFSC"],
    ],
  ],
  [
    "Education & experience",
    [
      ["qualification", "Highest qualification", "text", true],
      ["institution", "Institution", "text", true],
      ["company_name", "Most recent employer", "text", true],
      ["previous_role", "Previous designation", "text", true],
      ["start_date", "Employment start", "date", true],
      ["end_date", "Employment end", "date", true],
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
          Date.parse(v) > Date.now())
      )
        return "Check " + label;
    }
  if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(a.pan_number)) return "Check your PAN";
  if (!/^\d{4}$/.test(a.aadhaar_number))
    return "Use only the last four Aadhaar digits";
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
  a.bank_ifsc = a.bank_ifsc.toUpperCase();
  a.permanent_address ||= a.current_address;
  return a;
}
