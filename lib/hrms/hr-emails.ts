/**
 * The four HR emails, laid out like the designs in mailstheyshouldreceiveonstatuschange/.
 * Tables and inline styles only, so they look the same in Gmail, Outlook and phone apps.
 */

export const HR_EMAIL_KINDS = ["welcome", "confirmation", "notice", "promotion"] as const;
export type HrEmailKind = (typeof HR_EMAIL_KINDS)[number];

export const HR_EMAIL_LABEL: Record<HrEmailKind, string> = {
  welcome: "Welcome",
  confirmation: "Confirmation (permanent)",
  notice: "Notice period",
  promotion: "Promotion / salary change",
};

/** Everything an email can show. Missing values print as a dash, never as "undefined". */
export interface HrEmailData {
  date?: string;              // the date at the top (the day it is sent), YYYY-MM-DD
  name?: string;              // full name
  designation?: string;
  joining_date?: string;
  reporting_time?: string;    // "9:45 AM"
  report_to?: string;         // welcome: who they report to on the first day
  onboarding_link?: string;   // welcome: the self-onboarding form
  effective_date?: string;
  monthly_salary?: number;    // rupees a month
  annual_ctc?: number;        // rupees a year (shown as LPA)
  notice_label?: string;      // "2 months", "7 days (probation)"
  resignation_date?: string;
  notice_start?: string;
  last_working_day?: string;
  handover_to?: string;
  new_designation?: string;
  reporting_to?: string;
  payroll_from?: string;
  salary_changed?: boolean;   // promotion: false when only the designation changes
}

const C = { green: "#022008", red: "#b8273f", yellow: "#ffdd5c", cream: "#f3eee6", box: "#f7f3ec", line: "#e6dfd2", muted: "#7a776f", text: "#3b3a36", slate: "#3d4a40" };
const HEAD = "'Unbounded','Archivo Black','Arial Black',Arial,sans-serif";
const BODY = "'Manrope','Segoe UI',Arial,sans-serif";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const dash = (s: unknown) => (s === null || s === undefined || String(s).trim() === "" ? "—" : esc(s));

export function fmtDate(d?: string | null): string {
  if (!d || !/^\d{4}-\d\d-\d\d/.test(d)) return "";
  return new Date(d.slice(0, 10) + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}
const D = (d?: string) => dash(fmtDate(d));
const firstName = (n?: string) => (n ?? "").trim().split(/\s+/)[0] || "there";
const rupees = (n: number) => Math.round(n).toLocaleString("en-IN");
const lpa = (ctc: number) => {
  const v = ctc / 100000;
  return (Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0$/, ""));
};
function salary(d: HrEmailData) {
  const ctc = Number(d.annual_ctc ?? 0), month = Number(d.monthly_salary ?? (ctc ? ctc / 12 : 0));
  if (!(month > 0)) return "—";
  return `&#8377;${rupees(month)}/-${ctc > 0 ? ` (${lpa(ctc)} LPA)` : ""}`;
}

/**
 * Notice period in days. Keka stored "2" for many people where HR means 2 months,
 * so a value of 12 or less is read as months.
 */
export function noticeLengthDays(days: number | null | undefined): number {
  const n = Number(days ?? 0);
  if (!(n > 0)) return 0;
  return n <= 12 ? n * 30 : n;
}

/** Notice period in words: 60 days reads "2 months". */
export function noticeWords(days: number | null | undefined, probation = false): string {
  const n = probation ? Number(days ?? 0) : noticeLengthDays(days);
  if (!(n > 0)) return "";
  const words = n % 30 === 0 && n >= 60 ? `${n / 30} months` : n === 30 ? "1 month" : `${n} day${n === 1 ? "" : "s"}`;
  return probation ? `${words} (probation)` : words;
}

// ---------- building blocks ----------
function header(kicker: string, title: string, sub: string, band: string, titleColor: string, kickerColor: string, subColor: string, date: string, logo: string, stripe: [string, string]) {
  return `
<tr><td style="padding:0">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
    <td class="hpx" style="background:#ffffff;padding:22px 28px" valign="middle"><img src="${esc(logo)}" width="104" alt="Vivid View" style="display:block;border:0;width:104px;height:auto"></td>
    <td class="hpx" style="background:${C.green};padding:22px 28px;text-align:right;width:120px" valign="middle">
      <div style="font:600 10px/1.4 ${BODY};letter-spacing:3px;color:${C.yellow}">INTERNAL</div>
      <div style="font:400 13px/1.5 ${BODY};color:#ffffff">${D(date)}</div>
    </td>
  </tr></table>
</td></tr>
<tr><td class="px" style="background:${band};padding:30px 40px 30px 40px">
  <div style="font:600 11px/1.4 ${BODY};letter-spacing:3px;color:${kickerColor};text-transform:uppercase">${kicker}</div>
  <div class="ttl" style="font:800 27px/1.2 ${HEAD};color:${titleColor};margin-top:10px">${title}</div>
  <div style="font:400 15px/1.6 ${BODY};color:${subColor};margin-top:12px">${sub}</div>
</td></tr>
<tr><td style="padding:0;line-height:0;font-size:0">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
    <td style="background:${stripe[0]};height:6px;width:60%;font-size:0;line-height:0">&nbsp;</td>
    <td style="background:${stripe[1]};height:6px;font-size:0;line-height:0">&nbsp;</td>
  </tr></table>
</td></tr>`;
}

const p = (html: string) => `<p style="margin:0 0 14px;font:400 15px/1.65 ${BODY};color:${C.text}">${html}</p>`;
const b = (html: string) => `<b style="color:${C.green}">${html}</b>`;

function details(title: string, rows: [string, string][]) {
  return `
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:${C.box};margin:8px 0 22px">
  <tr><td class="bx" style="padding:22px 26px 8px">
    <div style="font:800 17px/1.3 ${HEAD};color:${C.green};padding-bottom:12px;border-bottom:1px solid ${C.line}">${title}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
      ${rows.map(([k, v], i) => `<tr>
        <td style="padding:11px 0;font:400 13px/1.4 ${BODY};color:${C.muted};width:44%;${i < rows.length - 1 ? `border-bottom:1px solid ${C.line}` : ""}">${k}</td>
        <td style="padding:11px 0;font:500 14px/1.4 ${BODY};color:${C.green};word-break:break-word;${i < rows.length - 1 ? `border-bottom:1px solid ${C.line}` : ""}">${v}</td>
      </tr>`).join("")}
    </table>
  </td></tr>
</table>`;
}

function callout(kicker: string, html: string, color: string, kickerColor: string) {
  return `
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:6px 0 22px">
  <tr><td style="border:1.5px solid ${color};padding:16px 20px">
    <div style="font:700 11px/1.4 ${BODY};letter-spacing:2px;color:${kickerColor};text-transform:uppercase;margin-bottom:6px">${kicker}</div>
    <div style="font:400 14px/1.6 ${BODY};color:${C.text}">${html}</div>
  </td></tr>
</table>`;
}

function bullets(items: string[], color: string) {
  return `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:2px 0 20px">${items.map((t) => `
  <tr><td valign="top" style="padding:5px 12px 5px 0"><div style="width:9px;height:9px;background:${color};margin-top:6px"></div></td>
  <td style="padding:3px 0;font:400 14px/1.6 ${BODY};color:${C.text}">${t}</td></tr>`).join("")}</table>`;
}

function button(href: string, label: string) {
  return `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:4px 0 22px"><tr>
  <td style="background:${C.green}"><a href="${esc(href)}" style="display:inline-block;padding:13px 24px;font:700 14px/1 ${BODY};color:#ffffff;text-decoration:none">${esc(label)}</a></td>
</tr></table>`;
}

const SIGN = `
${p("Warm regards,")}
<div style="font:700 15px/1.4 ${BODY};color:${C.green}">Ritesh Poshetwar</div>
<div style="font:400 13px/1.5 ${BODY};color:${C.muted}">CEO &amp; Founder, Vivid View</div>`;

const FOOTER = `
<tr><td class="px" style="background:${C.green};padding:26px 40px 18px">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
    <td class="stack" style="font:400 13px/1.8 ${BODY};color:#ffffff">+91 9000 219712<br><a href="mailto:contact@thevividview.in" style="color:#ffffff;text-decoration:none">contact@thevividview.in</a><br>Hitech City, Hyderabad, 500081</td>
    <td class="stack" align="right" valign="bottom" style="font:700 13px/1.8 ${BODY};letter-spacing:1px"><a href="https://www.thevividview.in" style="color:${C.yellow};text-decoration:none">www.thevividview.in</a></td>
  </tr></table>
  <div style="border-top:1px solid #2c3f2f;margin-top:14px;padding-top:12px;font:400 11px/1.6 ${BODY};color:#a9b3a6">This is a confidential internal communication from Vivid View, meant only for the person it is addressed to.</div>
</td></tr>
<tr><td style="background:${C.red};height:6px;font-size:0;line-height:0">&nbsp;</td></tr>`;

function page(title: string, head: string, body: string, preheader = "") {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700&family=Unbounded:wght@700;800&display=swap" rel="stylesheet">
<style>
@media (max-width:480px){
  .px{padding-left:20px!important;padding-right:20px!important}
  .hpx{padding:16px 16px!important}
  .bx{padding:18px 16px 6px!important}
  .stack{display:block!important;width:100%!important;text-align:left!important}
  .ttl{font-size:23px!important}
}
</style></head>
<body style="margin:0;padding:0;background:${C.cream};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(preheader)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:${C.cream}"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;background:#ffffff">
${head}
<tr><td class="px" style="padding:32px 40px 26px">${body}${SIGN}</td></tr>
${FOOTER}
</table></td></tr></table></body></html>`;
}

// ---------- the four emails ----------
export function renderHrEmail(kind: HrEmailKind, d: HrEmailData, logo: string): { subject: string; html: string } {
  const name = dash(d.name), first = esc(firstName(d.name));
  if (kind === "welcome") {
    const head = header("Welcome aboard", `Welcome to the team,<br><span style="color:${C.yellow}">${first}</span>!`,
      d.designation?.trim() ? `We&#8217;re excited to have you join Vivid View as our new ${esc(d.designation)}.` : "We&#8217;re excited to have you join Vivid View.", C.green, "#ffffff", C.yellow, "#d8ded6", d.date ?? "", logo, [C.red, C.yellow]);
    const body = p(`Dear ${name},`) + p("We are delighted to welcome you to Vivid View. Here is everything you need for your first day.")
      + details("Your first day", [["Joining date", D(d.joining_date)], ["Reporting time", dash(d.reporting_time || "9:45 AM")], ["Report to", dash(d.report_to || "Mr. Ritesh Poshetwar")], ["Office", "Hitech City, Hyderabad, 500081"]])
      + `<div style="font:700 15px/1.4 ${BODY};color:${C.green};margin:0 0 6px">Documents to upload</div>`
      + p("You don&#8217;t need to bring any documents. Please keep soft copies of these ready, and upload them to our CRM during onboarding:")
      + bullets(["Educational certificates", "Birth certificate", "Offer, experience and relieving letters from previous employers", "Last three months&#8217; pay slips", "A passport-size photograph", "ID and address proof (Aadhaar / PAN / Passport)"], C.red)
      + (d.onboarding_link ? p("Fill in your details and upload these on your onboarding form:") + button(d.onboarding_link, "Open my onboarding form") : "")
      + callout("Please read before you join", `We have attached our ${b("HR Rules &amp; Regulations")}. It covers office timings, attendance, probation, leave, holidays and payroll in one place. Please read it before your first day, and bring any questions with you.`, C.green, C.green)
      + p("If you have any questions before you join, simply reply to this email.<br>We look forward to seeing you!");
    return { subject: `Welcome to Vivid View, ${firstName(d.name)}!`, html: page("Welcome to Vivid View", head, body, `Your first day is ${fmtDate(d.joining_date)}. Your onboarding form and the HR Rules are inside.`) };
  }
  if (kind === "confirmation") {
    const head = header("Employment confirmation", "Congratulations, you&#8217;re now a permanent member of the team!",
      "Thank you for your hard work and dedication during your probation.", C.red, "#ffffff", C.yellow, "#f6dfe3", d.date ?? "", logo, [C.red, C.yellow]);
    const body = p(`Dear ${name},`)
      + p(`We are pleased to inform you that you have successfully completed your probation period. Your full-time employment with Vivid View is confirmed with effect from ${b(D(d.effective_date))}.`)
      + details("Your confirmation details", [["Designation", dash(d.designation)], ["Effective date", D(d.effective_date)], ["Revised monthly salary", salary(d)], ["Notice period", dash(d.notice_label)]])
      + callout("What&#8217;s new for you", `From ${D(d.effective_date)}, your full leave benefits begin, including Casual Leave and Paid Leave. Please see the ${b("Leave")} sections of the HR Rules &amp; Regulations for how much leave you get and how to apply.`, C.red, C.red)
      + p("All other terms of your employment remain the same as per your offer letter and Employment Agreement. We look forward to your continued growth with us.");
    return { subject: "Your employment with Vivid View is confirmed", html: page("Employment confirmation", head, body, `Your full-time employment is confirmed from ${fmtDate(d.effective_date)}.`) };
  }
  if (kind === "notice") {
    const head = header("Notice period", "Your notice period details", "Here is everything you need to know about your last days with us.",
      C.slate, "#ffffff", C.yellow, "#d6dcd5", d.date ?? "", logo, [C.red, C.yellow]);
    const body = p(`Dear ${name},`)
      + p(`This is to acknowledge your resignation dated ${b(D(d.resignation_date))}. Your notice period begins on ${b(D(d.notice_start))}, and your last working day will be ${b(D(d.last_working_day))}.`)
      + details("Notice period details", [["Resignation date", D(d.resignation_date)], ["Notice period", dash(d.notice_label)], ["Last working day", D(d.last_working_day)], ["Handover to", dash(d.handover_to)]])
      + `<div style="font:700 15px/1.4 ${BODY};color:${C.green};margin:0 0 6px">Before your last working day, please</div>`
      + bullets(["Hand over all ongoing work, design files and project details", "Return any company property in your possession, such as your laptop, ID card and access cards", "Share the login credentials for all company accounts"], C.slate)
      + callout("Please note", "The HR Rules &amp; Regulations on attendance and leave continue to apply until your last working day. Your performance and conduct are expected to stay at the same standard. If your performance falls below expectations during this period, Vivid View may terminate your employment with immediate effect.", C.red, C.red)
      + p("Your full and final settlement will be processed as per the regular payroll cycle. Your relieving letter and experience letter will be issued once your exit formalities are complete.")
      + p("Thank you for your contribution to Vivid View. We wish you all the very best for the future.");
    return { subject: "Your notice period details", html: page("Notice period", head, body, `Your last working day is ${fmtDate(d.last_working_day)}.`) };
  }
  const who = dash(d.reporting_to);
  const newRole = (d.new_designation ?? "").trim(), oldRole = (d.designation ?? "").trim();
  const promoted = !!newRole && newRole.toLowerCase() !== oldRole.toLowerCase();
  const paid = d.salary_changed !== false;
  // Same template for a hike without a new title, worded as a salary revision.
  const head = header(promoted ? "Promotion" : "Salary revision",
    promoted ? `Congratulations on your promotion, ${first}!` : `Congratulations on your salary revision, ${first}!`,
    "Your hard work and talent have made a real difference to Vivid View.", C.yellow, C.green, C.red, C.text, d.date ?? "", logo, [C.red, C.yellow]);
  const rows: [string, string][] = promoted
    ? [["Previous designation", dash(oldRole)], ["New designation", dash(newRole)], ["Effective date", D(d.effective_date)], [paid ? "Revised monthly salary" : "Monthly salary", salary(d)], ["Reporting to", who]]
    : [["Designation", dash(oldRole || newRole)], ["Effective date", D(d.effective_date)], ["Revised monthly salary", salary(d)], ["Reporting to", who]];
  const body = p(`Dear ${name},`)
    + p(promoted
      ? `In recognition of your outstanding performance and contribution, we are delighted to promote you to ${b(esc(newRole))} with effect from ${b(D(d.effective_date))}.`
      : `In recognition of your outstanding performance and contribution, we are delighted to revise your salary with effect from ${b(D(d.effective_date))}.`)
    + details(promoted ? "Your new role" : "Your revised salary", rows)
    + p([promoted ? `${who} will walk you through your new responsibilities.` : "",
      paid ? `Your revised salary will apply from the payroll cycle starting ${D(d.payroll_from || d.effective_date)}.` : "",
      "All other terms of your employment remain unchanged."].filter(Boolean).join(" "))
    + p("We are proud of what you have achieved and look forward to your continued success with us.");
  return {
    subject: promoted ? `Congratulations on your promotion, ${firstName(d.name)}!` : `Your salary revision, ${firstName(d.name)}`,
    html: page(promoted ? "Promotion" : "Salary revision", head, body, promoted ? `You are now ${newRole} from ${fmtDate(d.effective_date)}.` : `Your revised salary applies from ${fmtDate(d.effective_date)}.`),
  };
}
