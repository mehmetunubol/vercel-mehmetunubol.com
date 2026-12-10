import { NextResponse, type NextRequest } from "next/server";
import { DRIVE_READONLY_SCOPE, getDriveAccessToken, sessionHasScope } from "@/lib/auth";
import { getOrCreateChecklistFolder } from "@/lib/drive";
import { listStatementSources, loadMonth } from "@/lib/statements/history";

// Reading a year of CSVs is quick, but listing folders is several round
// trips — give it room.
export const maxDuration = 60;

// GET                → every month's totals (trend), oldest first
// GET ?month=YYYY-MM → that month's full breakdown + its links
export async function GET(req: NextRequest) {
  const accessToken = await getDriveAccessToken(req);
  if (!accessToken) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  // Without drive.readonly the skill's folder is invisible, which would look
  // like "no history" — say what's actually needed instead.
  if (!(await sessionHasScope(req, DRIVE_READONLY_SCOPE))) {
    return NextResponse.json({ error: "needs_reauth" }, { status: 403 });
  }

  const month = req.nextUrl.searchParams.get("month");
  if (month !== null && !/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json({ error: "invalid_month" }, { status: 400 });
  }

  const paymentsFolderId = await getOrCreateChecklistFolder(accessToken, "payments");
  const { skillFolderFound, sources } = await listStatementSources(accessToken, paymentsFolderId);

  if (month) {
    const source = sources.find((s) => s.month === month);
    if (!source) return NextResponse.json({ error: "not_found" }, { status: 404 });
    const { history, analysis } = await loadMonth(accessToken, source);
    return NextResponse.json({ ...history, analysis });
  }

  const months = await Promise.all(sources.map(async (s) => (await loadMonth(accessToken, s)).history));
  return NextResponse.json({ skillFolderFound, months });
}
