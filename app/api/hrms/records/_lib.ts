import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { HRMS_FEATURES } from "@/lib/hrms/features";
import { getHrmsFeatures } from "@/lib/hrms/settings";

/** A refusal when this resource belongs to an HRMS part that is switched off, otherwise null. */
export async function resourceOff(admin: SupabaseClient, workspaceId: string, resource: string) {
  const f = HRMS_FEATURES.find((x) => x.resource === resource);
  if (!f || (await getHrmsFeatures(admin, workspaceId))[f.key]) return null;
  return NextResponse.json({ error: `${f.label} is switched off. A super admin can switch it on in HRMS settings.` }, { status: 403 });
}

/** Validate employee links when using the server client, which bypasses row policies. */
export async function validEmployeeLinks(admin:SupabaseClient, workspaceId:string, fields:Record<string,unknown>) {
  const ids=[...new Set(["employee_id","reviewer_employee_id","to_employee_id"].map(k=>fields[k]).filter(id=>id!=null))];
  if(!ids.length) return true;
  if(ids.some(id=>typeof id!=="string")) return false;
  const {data,error}=await admin.from("hr_employees").select("id").eq("workspace_id",workspaceId).in("id",ids);
  return !error && data?.length===ids.length;
}

/** Copies only whitelisted keys; empty strings become null so optional columns clear cleanly. */
export function pickFields(body: Record<string, unknown>, allowed: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of allowed) {
    if (!(key in body)) continue;
    const v = body[key];
    out[key] = v === "" ? null : v;
  }
  return out;
}
