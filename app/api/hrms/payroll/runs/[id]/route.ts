import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { adminClient, getAuthContext, isHR } from "../../../attendance/_lib/helpers";
import { previewRun } from "../../_lib/engine";

type Params = { params: Promise<{ id: string }> };

/** Preview and save a reviewed draft, approve it, then confirm its external payment. */
export async function POST(request: NextRequest, { params }: Params) {
  const { id } = await params;
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isHR(ctx.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const admin = adminClient();
  const { data: run } = await admin.from("hr_payroll_runs").select("*")
    .eq("id", id).eq("workspace_id", ctx.workspaceId).maybeSingle();
  if (!run) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const body = await request.json().catch(() => ({}));
  try {
    const action = body.action;
    if (["approve","pay","undo_payment","resolve_exclusion"].includes(action) && ctx.role!=="super_admin")
      return NextResponse.json({error:"Only a super admin can confirm payroll."},{status:403});
    if(action==="pay" || action==="undo_payment" || action==="resolve_exclusion"){
      if(action!=="resolve_exclusion" && (!Number.isSafeInteger(body.payment_revision) ||
        !Array.isArray(body.employee_ids) || !body.employee_ids.length ||
        body.employee_ids.some((v:unknown)=>typeof v!=="string" || !/^[a-f0-9-]{36}$/.test(v))))
        throw new Error("Refresh payments and select employees.");
      const reference=typeof body.reference==="string"?body.reference.trim():"";
      if(!reference || reference.length>200) throw new Error("Enter a payment reference or resolution note.");
      const {error}=await admin.rpc("hr_payroll_decision",{ws:ctx.workspaceId,actor:ctx.userId,rid:id,
        revision:body.revision??null,operation:action,payload:{reference,employee_id:body.employee_id,employee_ids:body.employee_ids,payment_revision:body.payment_revision}});
      if(error) throw new Error(error.code==="PGRST202"?"Payroll setup 78 is required.":error.message);
      return NextResponse.json({ok:true});
    }
    if (["preview", "process", "approve"].includes(action)) {
      if (run.status === "approved") throw new Error("Approved runs are locked");
      const options = action === "approve" ? run.review_plan?.options : body.options;
      if (!options || ![options.attendance,options.wfh,options.unpaid].every(x => typeof x === "boolean"))
        throw new Error("Review the run before processing.");
      const { plan, review, evidence } = await previewRun(admin, ctx.workspaceId, run, options);
      if (action === "preview") return NextResponse.json(review);
      if(!plan.slips.length) throw new Error("Include at least one employee.");
      if (review.rows.some(r => r.errors.length)) throw new Error("Resolve payroll errors first.");
      if (review.open && action === "approve") throw new Error("The salary cycle is still open.");
      if (review.token !== (action === "approve" ? run.review_plan?.token : body.token))
        throw new Error("Payroll inputs changed. Review and process again.");
      const { error } = await admin.rpc(action==="approve"?"hr_payroll_decision":"hr_commit_payroll", {
        ws:ctx.workspaceId, actor:ctx.userId, rid:id, operation:action,
        revision:body.revision ?? null, payload:{...plan,token:review.token,evidence:action==="approve"?run.review_plan.evidence:evidence}
      });
      if (error) throw new Error(error.code === "PGRST202" ? "Check payroll setup 77 and 78 before continuing." : error.message);
      return NextResponse.json({ok:true});
    }
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  const { id } = await params;
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isHR(ctx.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const admin = adminClient();
  const { data: run } = await admin.from("hr_payroll_runs").select("status")
    .eq("id", id).eq("workspace_id", ctx.workspaceId).maybeSingle();
  if (!run) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (run.status === "approved") return NextResponse.json({ error: "Approved runs cannot be deleted" }, { status: 409 });

  const {error} = await admin.rpc("hr_commit_payroll", {
    ws:ctx.workspaceId,actor:ctx.userId,rid:id,operation:"delete",revision:_request.nextUrl.searchParams.get("revision"),payload:{}
  });
  if (error) return NextResponse.json({error:error.message},{status:409});
  return NextResponse.json({ ok: true });
}
