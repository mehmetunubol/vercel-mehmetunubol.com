import { NextResponse, type NextRequest } from "next/server";
import { getDriveAccessToken } from "@/lib/auth";
import { trashFile } from "@/lib/drive";

// Moves a removed upload to Drive's trash. The checklist entry itself is
// removed client-side (the client owns state.json writes); this only
// handles the Drive file, and only for files this app created.
export async function DELETE(req: NextRequest) {
  const accessToken = await getDriveAccessToken(req);
  if (!accessToken) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { fileId } = ((await req.json().catch(() => ({}))) ?? {}) as { fileId?: unknown };
  if (typeof fileId !== "string" || !/^[\w-]{10,}$/.test(fileId)) {
    return NextResponse.json({ error: "invalid fileId" }, { status: 400 });
  }

  try {
    await trashFile(accessToken, fileId);
  } catch (error) {
    const status = (error as { response?: { status?: number } }).response?.status;
    // Already gone — the goal (file not in the checklist) is met.
    if (status === 404) return NextResponse.json({ ok: true, alreadyGone: true });
    throw error;
  }
  return NextResponse.json({ ok: true });
}
