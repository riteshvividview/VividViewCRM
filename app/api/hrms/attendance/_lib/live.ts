import { broadcast } from "@/app/api/tasks/_lib/notify";

/** Channel every signed-in person in a workspace listens on for "attendance changed" (components/hrms/hrms-live.tsx). */
export const hrmsChannel = (workspaceId: string) => `hrms-sync:${workspaceId}`;

/**
 * Tells open screens in the workspace that attendance changed (a punch, a reason, an excuse, a correction).
 * Only a ping: screens re-read through the API, so no one sees data they couldn't already.
 */
export function pingHrms(workspaceId: string | null | undefined): Promise<void> {
  if (!workspaceId) return Promise.resolve();
  return broadcast([{ topic: hrmsChannel(workspaceId), event: "attendance" }]);
}
