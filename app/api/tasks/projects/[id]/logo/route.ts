import { NextResponse, type NextRequest } from "next/server";
import { loadProject } from "../../_lib";
import { presignR2, r2Enabled } from "../../../_lib/files";

/** The brand's logo picture. Callers add ?v=<logo id>, so browsers can keep it until the logo changes. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await loadProject(id);
  if ("error" in r) return r.error;
  const { data } = await r.admin.from("brand_assets").select("file_path").eq("project_id", id).eq("kind", "logo").maybeSingle();
  if (!data || !r2Enabled()) return NextResponse.json({ error: "No logo" }, { status: 404 });
  return NextResponse.redirect(await presignR2(data.file_path, undefined, 3600), { status: 302, headers: { "Cache-Control": "private, max-age=3000" } });
}
