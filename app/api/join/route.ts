import { createHash, createHmac, randomInt } from "node:crypto";
import { adminClient } from "../hrms/attendance/_lib/helpers";
import { sendEmail } from "@/lib/brevo/client";
import { isEmail, normEmail } from "@/lib/auth/server";
import { readAnswers, validate, DOC_SLOTS, checkDocs, isWorkEmail, WORK_EMAIL_RULE } from "@/lib/hrms/intake";
import { notifyUsers } from "@/app/api/tasks/_lib/notify";

function reply(error = "", status = 400) {
  return Response.json(error ? { error } : { ok: true }, {
    status: error ? status : 200,
    headers: { "Cache-Control": "no-store" },
  });
}
export async function POST(request: Request) {
  try {
    if (Number(request.headers.get("content-length")) > 4300000)
      return reply("Files are too large. Keep each under 1 MB.");
    const form = await request.formData();
    const token = String(form.get("token"));
    const action = form.get("action");
    const closed =
      "This link is invalid, expired or already used. Contact your manager.";
    if (!/^[a-f0-9]{64}$/.test(token)) return reply(closed);
    const hash = createHash("sha256").update(token).digest("hex");
    const db = adminClient();
    const active = () => new Date().toISOString();
    const { data: r, error } = await db
      .from("hr_intake")
      .select("id,workspace_id,sent_at,sends,attempts,code_hash")
      .eq("token_hash", hash)
      .eq("state", "open")
      .gt("expires_at", active())
      .maybeSingle();
    if (error) return reply("Invitations are unavailable. Try later.", 503);
    if (!r) return reply(closed);
    if (action === "check") {
      // The CEO sees when the link was first opened.
      await db.from("hr_intake").update({ opened_at: active() }).eq("id", r.id).is("opened_at", null);
      return reply();
    }
    const email = normEmail(form.get("email"));
    if (!isEmail(email) || /[\x00-\x1f,;<>]/.test(email))
      return reply("Enter a valid email address.");
    if (!isWorkEmail(email)) return reply(WORK_EMAIL_RULE);
    const digest = (code: string) =>
      createHmac("sha256", process.env.SUPABASE_SERVICE_ROLE_KEY!)
        .update(JSON.stringify([token, email, code]))
        .digest("hex");
    // Compare-and-set prevents concurrent sends, guesses or submissions using stale state.
    const change = (patch: Record<string, unknown>) =>
      db
        .from("hr_intake")
        .update(patch)
        .eq("id", r.id)
        .eq("state", "open")
        .eq("sends", r.sends)
        .eq("attempts", r.attempts)
        .gt("expires_at", active())
        .select("id")
        .maybeSingle();
    const elapsed = Date.now() - Date.parse(r.sent_at);
    if (action === "send") {
      if (r.sends >= 6)
        return reply("Request a fresh link from your manager.", 429);
      if (elapsed < 60000)
        return reply("Wait a minute before requesting another code.", 429);
      const code = String(randomInt(100000, 1000000));
      if (
        !(
          await change({
            code_hash: digest(code),
            sent_at: active(),
            sends: r.sends + 1,
            attempts: 0,
          })
        ).data
      )
        return reply("Please retry.");
      await sendEmail({
        to: email,
        subject: "Your employee onboarding code",
        htmlContent:
          "Your verification code is <b>" +
          code +
          "</b>. It expires in 10 minutes. Do not share it.",
      });
      return reply();
    }
    if (
      action !== "submit" ||
      !r.code_hash ||
      elapsed > 600000 ||
      r.attempts >= 5
    )
      return reply("Request a new verification code.");
    if (!(await change({ attempts: r.attempts + 1 })).data)
      return reply("Please retry.");
    r.attempts++;
    if (digest(String(form.get("code"))) !== r.code_hash) {
      return reply("Check your email and verification code.");
    }
    const answers = readAnswers(form);
    const issue = validate(answers);
    if (issue) return reply(issue);
    if (form.get("confirm_account") !== answers.bank_account_number)
      return reply("Bank account numbers do not match.");
    if (!form.has("consent"))
      return reply("Confirm your details before submitting.");
    const documents: Record<string, string> = {};
    const kinds: Record<string, string> = {};
    for (const key of DOC_SLOTS) {
      const file = form.get(key);
      if (!(file instanceof File) || !file.size) continue;
      if (file.size > 1000000) return reply("Maximum 1 MB per file.");
      const buf = Buffer.from(await file.arrayBuffer());
      const mime =
        buf.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
          ? "image/png"
          : buf[0] === 255 && buf[1] === 216 && buf[2] === 255
            ? "image/jpeg"
            : buf.subarray(0, 5).toString("latin1") === "%PDF-"
              ? "application/pdf"
              : null;
      if (!mime) return reply("Upload PDF, PNG or JPEG files only.");
      kinds[key] = mime;
      documents[key] = "data:" + mime + ";base64," + buf.toString("base64");
    }
    const docIssue = checkDocs(kinds);
    if (docIssue) return reply(docIssue);
    const result = await change({
      state: "submitted",
      email,
      answers,
      documents,
      submitted_at: active(),
      token_hash: null,
      code_hash: null,
    });
    if (!result.data)
      return reply("Unable to submit. Check whether the link is still active.");
    // Tell the workspace's super admins there is a submission to review. A failed notice never blocks the submission.
    try {
      const { data: admins } = await db.from("profiles").select("user_id").eq("workspace_id", r.workspace_id).eq("role", "super_admin").not("disabled", "is", true);
      await notifyUsers(db, r.workspace_id, (admins ?? []).map((a) => a.user_id), {
        type: "hr_request", title: "New employee details to review",
        body: answers.full_name + " submitted their onboarding details. Open HRMS, Employees, Add Employee to review.",
      });
    } catch {}
    return reply();
  } catch {
    return reply(
      "Unable to complete your request. Please try again later.",
      503,
    );
  }
}
