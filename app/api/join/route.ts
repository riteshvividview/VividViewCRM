import { createHash, createHmac, randomInt } from "node:crypto";
import { adminClient } from "../hrms/attendance/_lib/helpers";
import { sendEmail } from "@/lib/brevo/client";
import { isEmail, normEmail } from "@/lib/auth/server";
import { readAnswers, validate, DOC_SLOTS, checkDocs, isWorkEmail, WORK_EMAIL_RULE, DOC_TYPES, DOC_MAX_BYTES, sniffType, slotFile } from "@/lib/hrms/intake";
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
      return reply("The form is too large. Please refresh the page and try again.");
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
    // Documents go straight to private storage through a one-time link, so their size doesn't matter.
    if (action === "upload") {
      const slot = String(form.get("slot") ?? ""), type = String(form.get("type") ?? ""), size = Number(form.get("size"));
      if (!(DOC_SLOTS as readonly string[]).includes(slot)) return reply("Choose a document slot.");
      if (!DOC_TYPES[type]) return reply("Upload a PDF or a photo (JPEG, PNG, WEBP or HEIC).");
      if (!(size > 0) || size > DOC_MAX_BYTES) return reply("This file is over 25 MB. Please upload a smaller photo or PDF.");
      const path = `intake/${r.id}/${slotFile(slot)}.${DOC_TYPES[type]}`;
      const { data, error: e } = await db.storage.from("hr-documents").createSignedUploadUrl(path, { upsert: true });
      if (e || !data) return reply("Uploads are unavailable right now. Please try again.", 503);
      return Response.json({ path, token: data.token }, { headers: { "Cache-Control": "no-store" } });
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
      const path = String(form.get("doc:" + key) ?? "");
      if (!path) continue;
      if (!path.startsWith(`intake/${r.id}/${slotFile(key)}.`)) return reply("Upload your documents again.");
      const { data: file } = await db.storage.from("hr-documents").download(path);
      if (!file) return reply(`${key} did not upload. Choose the file again.`);
      const mime = sniffType(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
      if (!mime) return reply(`${key}: upload a PDF or a photo (JPEG, PNG, WEBP or HEIC).`);
      kinds[key] = mime;
      documents[key] = "storage:" + path;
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
        body: answers.full_name + " filled in the joining form. Open it to check their details and add their role and salary.",
        entity_type: "hrms_onboarding", entity_id: r.id,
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
