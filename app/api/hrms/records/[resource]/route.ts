import {previousEmployment,type ChecklistTask} from "../checklist-history";
import {payrollLock} from "../../attendance/_lib/payroll-lock";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { adminClient, getAuthContext, isHR } from "../../attendance/_lib/helpers";
import { RESOURCES } from "../_config";
import { pickFields, resourceOff, validEmployeeLinks } from "../_lib";
import { notifyCreated } from "../_notify";

type Params = { params: Promise<{ resource: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  const { resource } = await params;
  const cfg = RESOURCES[resource];
  if (!cfg) return NextResponse.json({ error: "Unknown resource" }, { status: 404 });

  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const off = await resourceOff(adminClient(), ctx.workspaceId, resource);
  if (off) return off;
  const hr = isHR(ctx.role);
  if (cfg.read === "hr" && !hr) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  let query = adminClient()
    .from(cfg.table)
    .select(cfg.select)
    .eq("workspace_id", ctx.workspaceId)
    .order(cfg.order.column, { ascending: cfg.order.ascending })
    .limit(1000);

  if (cfg.read === "own" && !hr) {
    if (!ctx.employeeId) return NextResponse.json({ records: [] });
    const cols = ["employee_id", ...(cfg.extraOwnerColumns ?? [])];
    query = query.or(cols.map((c) => `${c}.eq.${ctx.employeeId}`).join(","));
  }

  const sp = request.nextUrl.searchParams;
  for (const f of cfg.filters ?? []) {
    const v = sp.get(f);
    if (v) query = query.eq(f, v);
  }
  if (sp.get("mine") === "1" && ctx.employeeId) query = query.eq("employee_id", ctx.employeeId);

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  if (hr && resource === "checklists") {
    const tasks = (data ?? []) as unknown as ChecklistTask[];
    const scoped = tasks.filter(t => t.kind==="onboarding" || t.lifecycle_exit_id);
    const ids = [...new Set(scoped.map(t=>t.employee_id))];
    for(let i=0;i<ids.length;i+=100){
      const group=ids.slice(i,i+100);
      const { data: exits, error: failure } = await adminClient().from("hr_exits")
        .select("id,employee_id,last_working_day,next_joined_on,employment_started_on")
        .eq("workspace_id",ctx.workspaceId).eq("status","completed").not("next_joined_on","is",null)
        .in("employee_id",group);
      if (failure || !exits || exits.length===1000) return NextResponse.json({error:"Unable to verify employment periods"},{status:503});
      for(const task of scoped.filter(t=>group.includes(t.employee_id))){
        const prior=previousEmployment(task,exits);
        if(prior)Object.assign(task,{prior_exit:prior});
      }
    }
  }
  if (!hr && resource === "exits") for (const row of data ?? []) Reflect.deleteProperty(row,"exit_interview_notes");
  return NextResponse.json({ records: data ?? [], me: { employeeId: ctx.employeeId, isHR: hr, canDecide:ctx.role==="super_admin" } });
}

export async function POST(request: NextRequest, { params }: Params) {
  const { resource } = await params;
  const cfg = RESOURCES[resource];
  if (!cfg) return NextResponse.json({ error: "Unknown resource" }, { status: 404 });

  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const off = await resourceOff(adminClient(), ctx.workspaceId, resource);
  if (off) return off;
  const hr = isHR(ctx.role);
  if (cfg.create === "hr" && !hr) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await request.json().catch(() => ({}));
  // Non-HR can only set owner-editable fields, plus the target for feedback.
  const allowed = hr ? cfg.fields : [...(cfg.ownerFields ?? []), ...(resource === "feedback" ? ["to_employee_id", "kind"] : []), ...(resource === "exits" ? ["exit_type"] : [])];
  const row: Record<string, unknown> = pickFields(body, allowed);
  // New self-service records always start in the table's default (pending/requested) state.
  if (!hr && resource !== "goals") delete row.status;

  if (cfg.fields.includes("employee_id")) {
    // Non-HR always act as themselves; HR may target anyone and defaults to self for self-service records.
    if (!hr || (row.employee_id == null && cfg.create === "any")) {
      if (!ctx.employeeId) return NextResponse.json({ error: "Your account is not linked to an employee record" }, { status: 400 });
      row.employee_id = ctx.employeeId;
    }
  }

  for (const f of cfg.required) {
    if (row[f] === undefined || row[f] === null || row[f] === "") {
      return NextResponse.json({ error: `${f.replace(/_/g, " ")} is required` }, { status: 400 });
    }
  }

  if(resource==="wfh-requests"){
    row.status="pending";
    if(ctx.role!=="super_admin" || ctx.employeeId===row.employee_id) delete row.cut_percent;
    if(row.cut_percent!=null && !(Number(row.cut_percent)>=0 && Number(row.cut_percent)<=100))
      return NextResponse.json({error:"Invalid WFH cut"},{status:400});
  }
  if (resource === "wfh-requests" && String(row.to_date) < String(row.from_date)) {
    return NextResponse.json({ error: "The last day is before the first day" }, { status: 400 });
  }
  if (resource === "loans" && row.outstanding === undefined) row.outstanding = row.amount;
  if (cfg.stampCreatedBy) row.created_by = ctx.userId;

  const db = adminClient();
  if(!await validEmployeeLinks(db,ctx.workspaceId,row))
    return NextResponse.json({error:"Employee not found in this workspace"},{status:400});
  if(resource==="wfh-requests"){ const blocked=await payrollLock(db,ctx.workspaceId,row.employee_id,row.from_date,row.to_date); if(blocked)return blocked; }
  if(resource==="checklists" && row.kind==="offboarding"){
    const {data:exits,error}=await db.from("hr_exits").select("id,status").eq("workspace_id",ctx.workspaceId)
      .eq("employee_id",row.employee_id).in("status",["requested","approved","completed"]).is("next_joined_on",null);
    if(error)return NextResponse.json({error:"Unable to verify current exit"},{status:503});
    const open=exits.filter(x=>x.status!=="completed");
    const candidates=open.length?open:exits;
    if(candidates.length>1)return NextResponse.json({error:"Resolve multiple exits before adding tasks"},{status:409});
    if(candidates.length)row.lifecycle_exit_id=candidates[0].id;
  }
  if (resource === "exits") {
    if(hr)row.payroll_ack=body.payroll_ack;
    row.status ||= "requested";
    if (!hr) row.exit_type = "resignation";
  }
  const { data, error } = await (resource === "exits"
    ? db.rpc("hr_lifecycle",{ws:ctx.workspaceId,actor:ctx.userId,eid:row.employee_id,operation:"create",patch:row})
    : db.from(cfg.table).insert({ ...row, workspace_id: ctx.workspaceId }))
    .select(cfg.select)
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  if (!hr && resource === "exits") Reflect.deleteProperty(data,"exit_interview_notes");
  await notifyCreated(adminClient(), ctx, resource, data as unknown as Record<string, unknown>).catch(() => {});
  return NextResponse.json({ record: data });
}
