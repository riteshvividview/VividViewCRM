import {payrollLock} from "../../../attendance/_lib/payroll-lock";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { adminClient, getAuthContext, isHR } from "../../../attendance/_lib/helpers";
import { RESOURCES } from "../../_config";
import { pickFields, resourceOff, validEmployeeLinks } from "../../_lib";
import { settledExitNotes } from "../../settled-exit";
import { notifyUpdated } from "../../_notify";

type Params = { params: Promise<{ resource: string; id: string }> };

async function load(resource: string, id: string) {
  const cfg = RESOURCES[resource];
  if (!cfg) return { error: NextResponse.json({ error: "Unknown resource" }, { status: 404 }) };
  const ctx = await getAuthContext();
  if (!ctx) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };

  const admin = adminClient();
  const off = await resourceOff(admin, ctx.workspaceId, resource);
  if (off) return { error: off };
  const { data: existing } = await admin
    .from(cfg.table)
    .select("*")
    .eq("id", id)
    .eq("workspace_id", ctx.workspaceId)
    .maybeSingle();
  if (!existing) return { error: NextResponse.json({ error: "Not found" }, { status: 404 }) };

  const ownerCols = ["employee_id", ...(cfg.extraOwnerColumns ?? [])];
  let isOwner = !!ctx.employeeId && ownerCols.some((c) => existing[c] === ctx.employeeId);
  // A review is written by its reviewer; the reviewee only writes their own self-review.
  if (resource === "reviews") {
    isOwner = !!ctx.employeeId && (existing.reviewer_employee_id === ctx.employeeId ||
      (existing.review_type === "self" && existing.employee_id === ctx.employeeId));
  }
  return { cfg, ctx, admin, existing, isOwner, hr: isHR(ctx.role) };
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const { resource, id } = await params;
  const r = await load(resource, id);
  if ("error" in r) return r.error;
  const { cfg, ctx, admin, existing, isOwner, hr } = r;

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body))
    return NextResponse.json({error:"Expected a record update"},{status:400});
  let update: Record<string, unknown>;

  if (hr) {
    update = pickFields(body, cfg.fields);
  } else {
    if (!isOwner || !cfg.ownerFields) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const gate = cfg.ownerEditableWhen;
    if (gate && !gate.values.includes(existing[gate.field])) {
      return NextResponse.json({ error: "This record can no longer be edited" }, { status: 409 });
    }
    update = pickFields(body, cfg.ownerFields);
    if ("status" in update && !(cfg.ownerStatuses ?? []).includes(String(update.status))) {
      delete update.status;
    }
  }

  const settledExit = resource === "exits" && existing.status === "completed" && existing.fnf_status === "settled";
  const unchangedExit = settledExit && hr && Object.keys(body).length === 0;
  if (!unchangedExit && Object.keys(update).length === 0) return NextResponse.json({ error: "Nothing to update" }, { status: 400 });

  if(!await validEmployeeLinks(admin,ctx.workspaceId,update))
    return NextResponse.json({error:"Employee not found in this workspace"},{status:400});

  if (resource === "wfh-requests") {
    if(("status" in update || "cut_percent" in update || existing.status!=="pending") &&
       (ctx.role!=="super_admin" || (ctx.employeeId && [existing.employee_id,update.employee_id].includes(ctx.employeeId))))
      return NextResponse.json({error:"Another super admin must decide this request."},{status:403});
    if (update.cut_percent != null && (!(Number(update.cut_percent) >= 0) || Number(update.cut_percent) > 100)) {
      return NextResponse.json({ error: "The pay cut must be between 0 and 100%" }, { status: 400 });
    }
    const from = String(update.from_date ?? existing.from_date), to = String(update.to_date ?? existing.to_date);
    if (to < from) return NextResponse.json({ error: "The last day is before the first day" }, { status: 400 });
  }

  // A decided comp-off is final (its days are already credited to the leave balance).
  if(resource==="wfh-requests"){ const blocked=await payrollLock(admin,ctx.workspaceId,existing.employee_id,existing.from_date,existing.to_date); if(blocked)return blocked; }
  if(resource==="wfh-requests" && (update.from_date||update.to_date||update.employee_id)){
    const blocked=await payrollLock(admin,ctx.workspaceId,update.employee_id??existing.employee_id,update.from_date??existing.from_date,update.to_date??existing.to_date);
    if(blocked)return blocked;
  }
  if(resource==="checklists" && existing.lifecycle_exit_id && ((update.employee_id && update.employee_id!==existing.employee_id)||(update.kind && update.kind!==existing.kind)))
    return NextResponse.json({error:"Linked tasks must stay with their exit"},{status:409});
  if (resource === "comp-offs" && existing.status !== "pending" && "status" in update && update.status !== existing.status) {
    return NextResponse.json({ error: "This comp-off has already been decided" }, { status: 409 });
  }

  if (cfg.decisionStatuses && typeof update.status === "string" && cfg.decisionStatuses.includes(update.status)) {
    update.decided_by = ctx.userId;
    update.decided_at = new Date().toISOString();
  }
  if ("done" in update) update.done_at = update.done ? new Date().toISOString() : null;
  update.updated_at = new Date().toISOString();

  if (["expenses","loans"].includes(resource) && existing.payroll_run_id)
    return NextResponse.json({error:"This item has already been included in payroll"},{status:409});
  if(resource==="exits" && existing.status==="completed" &&
    ["exit_type","last_working_day","resignation_date"].some(key=>key in update && (update[key]||null)!==(existing[key]||null)))
    return NextResponse.json({error:"Use Correct completed exit in the employee profile."},{status:409});
  if (resource === "exits" && update.employee_id && update.employee_id !== existing.employee_id)
    return NextResponse.json({error:"An exit cannot be transferred to another employee"},{status:400});
  if (settledExit) {
    const notes = settledExitNotes(existing, update);
    if (!notes) return NextResponse.json({error:"Settlement already recorded. Use Correct completed exit for changes."},{status:409});
    if (!Object.keys(notes).length)
      return NextResponse.json({record:existing, unchanged:true, message:"No changes made"});
    update = notes;
  }
  const { data, error } = await (resource === "exits"
    ? admin.rpc("hr_lifecycle",{ws:ctx.workspaceId,actor:ctx.userId,eid:existing.employee_id,operation:"edit",xid:id,patch:{...update,payroll_ack:hr?body.payroll_ack:undefined,expected:existing.status}})
    : resource==="wfh-requests" ? admin.from(cfg.table).update(update).eq("id",id).eq("workspace_id",ctx.workspaceId).eq("status",existing.status)
    : resource==="expenses" ? admin.from(cfg.table).update(update).eq("id",id).eq("workspace_id",ctx.workspaceId).is("payroll_run_id",null)
    : admin.from(cfg.table).update(update).eq("id",id).eq("workspace_id",ctx.workspaceId))
    .select(cfg.select)
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  // Side effects of decisions
  if (resource === "comp-offs" && update.status === "approved" && existing.status === "pending") {
    await creditCompOff(admin, ctx.workspaceId, existing.employee_id, Number(existing.days), String(existing.worked_date));
  }
  if (resource === "tax-declarations" && !hr && existing.status === "rejected") {
    // A corrected declaration goes back to HR for verification.
    await admin.from(cfg.table).update({ status: "submitted" }).eq("id", id);
  }
  if (!hr && resource === "exits") Reflect.deleteProperty(data,"exit_interview_notes");
  await notifyUpdated(admin, ctx, resource, existing, data as unknown as Record<string, unknown>).catch(() => {});
  return NextResponse.json({ record: data });
}

/** Adds approved comp-off days to the employee's "Compensatory Off" (CO) leave balance. */
async function creditCompOff(admin: ReturnType<typeof adminClient>, workspaceId: string, employeeId: string, days: number, workedDate: string) {
  let { data: type } = await admin.from("hr_leave_types").select("id").eq("workspace_id", workspaceId).eq("code", "CO").maybeSingle();
  if (!type) {
    const created = await admin.from("hr_leave_types").insert({
      workspace_id: workspaceId, name: "Compensatory Off", code: "CO", days_per_year: 0, is_paid: true,
      requires_approval: true, approval_levels: "l1_only", carry_forward_limit: 0,
    }).select("id").single();
    type = created.data;
  }
  if (!type) return;
  const year = Number(workedDate.slice(0, 4));
  const { data: bal } = await admin.from("hr_leave_balances").select("id, total_days")
    .eq("employee_id", employeeId).eq("leave_type_id", type.id).eq("year", year).maybeSingle();
  if (bal) {
    await admin.from("hr_leave_balances").update({ total_days: Number(bal.total_days ?? 0) + days, updated_at: new Date().toISOString() }).eq("id", bal.id);
  } else {
    await admin.from("hr_leave_balances").insert({
      workspace_id: workspaceId, employee_id: employeeId, leave_type_id: type.id, year,
      total_days: days, used_days: 0, pending_days: 0, carried_forward_days: 0,
    });
  }
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  const { resource, id } = await params;
  const r = await load(resource, id);
  if ("error" in r) return r.error;
  const { cfg, ctx, admin, existing, isOwner, hr } = r;

  const gate = cfg.ownerEditableWhen;
  if (resource === "exits" && existing.status !== "requested") return NextResponse.json({error:"Decided exits are retained for employment history"},{status:409});
  if(resource==="wfh-requests" && existing.status==="approved")
    return NextResponse.json({error:"Approved WFH requests are retained for payroll."},{status:409});
  if (resource === "expenses" && existing.payroll_run_id)
    return NextResponse.json({error:"This claim is already included in payroll"},{status:409});
  const ownerMayDelete = isOwner && cfg.create === "any" && (!gate || gate.values.includes(existing[gate.field]));
  if (!hr && !ownerMayDelete) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  let removal = admin.from(cfg.table).delete().eq("id", id).eq("workspace_id", ctx.workspaceId);
  if(resource==="wfh-requests"){ const blocked=await payrollLock(admin,ctx.workspaceId,existing.employee_id,existing.from_date,existing.to_date); if(blocked)return blocked; }
  if(resource==="wfh-requests") removal=removal.eq("status",existing.status);
  if(resource==="expenses") removal=removal.is("payroll_run_id",null);
  if (resource === "exits") removal = removal.eq("status","requested");
  const { error } = await removal.select("id").single();
  if(resource==="exits" && error?.code==="23503")return NextResponse.json({error:"This exit has linked records. Review its offboarding tasks before removing it."},{status:409});
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
