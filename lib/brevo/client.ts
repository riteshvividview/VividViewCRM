const BREVO_API_URL = "https://api.brevo.com/v3/smtp/email";

interface SendEmailOptions {
  to: string | string[];
  subject: string;
  htmlContent: string;
  textContent?: string;
  /** Files sent with the email: base64 content and the file name the person sees. */
  attachments?: { name: string; content: string }[];
  replyTo?: string;
  /** Who the email is from. App emails are from ViVi; the HR letters are from the company. */
  senderName?: string;
}

export async function sendEmail({ to: recipients, subject, htmlContent, textContent, attachments, replyTo, senderName: from }: SendEmailOptions): Promise<void> {
  const all = [...new Set((Array.isArray(recipients) ? recipients : [recipients]).map((x) => x.trim()).filter(Boolean))];
  if (!all.length) throw new Error("No email address");
  const real = all.filter((x) => !/\.(test|invalid|example|localhost)$/i.test(x.split("@")[1] ?? ""));
  if (real.length < all.length && process.env.NODE_ENV !== "production") {
    const { appendFile } = await import("fs/promises");
    const { join } = await import("path");
    const { tmpdir } = await import("os");
    await appendFile(join(tmpdir(), "vividview-dev-mail.jsonl"), JSON.stringify({ to: all.filter((x) => !real.includes(x)), subject, htmlContent, attachments: attachments?.map((a) => a.name), at: new Date().toISOString() }) + "\n").catch(() => {});
  }
  if (!real.length) return;
  // Reserved domains (.test, .invalid, .example, .localhost) can never receive mail (above):
  // sending would only bounce and hurt the sender reputation. Locally they are kept in a file instead.
  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.BREVO_SENDER_EMAIL;
  const senderName = from ?? "ViVi";

  if (!apiKey || !senderEmail) {
    throw new Error("Brevo API key or sender email not configured");
  }

  const response = await fetch(BREVO_API_URL, {
    method: "POST",
    headers: {
      "api-key": apiKey,
      "Content-Type": "application/json",
      "Accept": "application/json",
    },
    body: JSON.stringify({
      sender: { name: senderName, email: senderEmail },
      to: real.map((email) => ({ email })),
      subject,
      htmlContent,
      ...(textContent ? { textContent } : {}),
      ...(attachments?.length ? { attachment: attachments } : {}),
      ...(replyTo ? { replyTo: { email: replyTo } } : {}),
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Brevo API error (${response.status}): ${error}`);
  }
}
