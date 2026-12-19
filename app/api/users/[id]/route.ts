import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import type { UserRole } from "@/types";
import { adminClient, forbidden, getCeo, notFound, setAccountActive, targetProfile } from "../_lib/access";
import { forgetProfile } from "@/lib/auth/fast";
import { isEmail, normEmail } from "@/lib/auth/server";
import { findRemoved, unlinkSocial } from "../_lib/remove";
import { isProtectedUser, PROTECTED_MESSAGE } from "@/lib/dev/server";

const VALID_ROLES: UserRole[] = ["super_admin", "hr", "team_lead", "employee"];

/**
 * PATCH { role?, disabled?, full_name?, email? } — change someone's role, switch their access
 * off / on, or correct their name and the email they sign in with. Their password and work stay.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ceo = await getCeo();
    if (!ceo) return forbidden();
    const { id } = await params;
    const admin = adminClient();
    const target = await targetProfile(admin, ceo, id);
    if (!target) return notFound();
    const body = await request.json().catch(() => ({}));

    if (body.role === undefined && body.disabled === undefined && body.full_name === undefined && body.email === undefined) {
      return NextResponse.json({ error: "No valid fields to update" }, { status: 400 });
    }
    // The CEO could otherwise lock themselves out of User Management.
    if (id === ceo.userId) {
      return NextResponse.json({ error: "You cannot change your own account here. Use Settings for your name." }, { status: 400 });
    }

    // Check everything before changing anything.
    const fullName = body.full_name === undefined ? null : String(body.full_name ?? "").trim().slice(0, 120);
    if (fullName === "") return NextResponse.json({ error: "Enter their full name" }, { status: 400 });
    const email = body.email === undefined ? null : normEmail(body.email);
    if (email !== null && !isEmail(email)) return NextResponse.json({ error: "Enter a valid email address" }, { status: 400 });

    if (email !== null) {
      const { data: u } = await admin.auth.admin.getUserById(id);
      if (!u.user) return notFound();
      const old = u.user.email ?? "";
      if (email !== old.toLowerCase()) {
        if (await isProtectedUser(admin, id)) return NextResponse.json({ error: "This user manages the developer console, so their email can't be changed here." }, { status: 400 });
        const { data: taken } = await admin.rpc("get_user_id_by_email", { user_email: email });
        if (taken) return NextResponse.json({ error: "Someone with this email already has an account" }, { status: 409 });
        if (await findRemoved(admin, ceo, email)) return NextResponse.json({ error: "This email belonged to someone who was removed. Add that person again instead, or use another email." }, { status: 409 });
        // The old Google account must not open this account any more.
        const social = await unlinkSocial(admin, u.user);
        if (social) return NextResponse.json({ error: `The old Google sign-in could not be unlinked: ${social}` }, { status: 400 });
        const { error } = await admin.auth.admin.updateUserById(id, { email, email_confirm: true, app_metadata: { ...u.user.app_metadata, last_email_at: null } });
        if (error) return NextResponse.json({ error: error.message }, { status: 400 });
        // HRMS keeps the address it knows them by (Keka matches on it), so fill it only when empty.
        await admin.from("hr_employees").update({ work_email: old }).eq("user_id", id).is("work_email", null);
      }
    }
    if (fullName) {
      const { error } = await admin.from("profiles").update({ full_name: fullName }).eq("user_id", id);
      forgetProfile(id);
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
      await admin.auth.admin.updateUserById(id, { user_metadata: { full_name: fullName } });
    }

    if (body.role !== undefined) {
      if (!VALID_ROLES.includes(body.role)) return NextResponse.json({ error: "Invalid role" }, { status: 400 });
      const { error } = await admin.from("profiles").update({ role: body.role }).eq("user_id", id);
      forgetProfile(id);
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (body.disabled === true && (await isProtectedUser(admin, id))) {
      return NextResponse.json({ error: PROTECTED_MESSAGE }, { status: 400 });
    }
    if (body.disabled !== undefined) {
      const err = await setAccountActive(admin, id, !body.disabled);
      if (err) return NextResponse.json({ error: err }, { status: 400 });
    }
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("PATCH /api/users/[id] error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

/** DELETE — deactivate (switches the login off; the account and its work are kept). */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ceo = await getCeo();
    if (!ceo) return forbidden();
    const { id } = await params;
    if (id === ceo.userId) return NextResponse.json({ error: "You cannot deactivate your own account" }, { status: 400 });
    const admin = adminClient();
    if (!(await targetProfile(admin, ceo, id))) return notFound();
    if (await isProtectedUser(admin, id)) return NextResponse.json({ error: PROTECTED_MESSAGE }, { status: 400 });
    const err = await setAccountActive(admin, id, false);
    if (err) return NextResponse.json({ error: err }, { status: 400 });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("DELETE /api/users/[id] error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
