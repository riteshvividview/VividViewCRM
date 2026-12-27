import type { SupabaseClient } from "@supabase/supabase-js";
import { notifyUsers } from "./notifications";
import { getActiveShift, getShiftById, timeToMinutes, tsToISTMinutes } from "./helpers";

const timeIST = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

/** The day's shift (their own, or the default). */
const dayShift = async (admin: SupabaseClient, workspaceId: string, employeeId: string, date: string, shiftId?: string | null) =>
  (shiftId && (await getShiftById(admin, shiftId))) || (await getActiveShift(admin, workspaceId, employeeId, date));

/**
 * When someone can leave. On time: clock-in + the full day (9 hours).
 * After the grace period (10:15 for the 9:45 shift) it is a half day, so they can leave when the shift ends (6:45 pm).
 */
export async function leaveTime(admin: SupabaseClient, workspaceId: string, employeeId: string, date: string, checkIn: string, shiftId?: string | null) {
  const shift = await dayShift(admin, workspaceId, employeeId, date, shiftId);
  const fullDay = new Date(new Date(checkIn).getTime() + Number(shift?.full_day_threshold_minutes ?? 540) * 60000);
  if (!shift || shift.is_flexible || shift.is_night_shift) return { at: fullDay, halfDay: false, fullDay };
  const late = tsToISTMinutes(checkIn) > timeToMinutes(shift.start_time) + Number(shift.grace_period_minutes ?? 0);
  if (!late) return { at: fullDay, halfDay: false, fullDay };
  const end = new Date(`${date}T${String(shift.end_time).slice(0, 5)}:00+05:30`);
  return { at: end, halfDay: true, fullDay };
}

/** "You clocked in at 9:41 am": once a day, whichever way they clocked in. */
export async function sendClockInNotice(admin: SupabaseClient, workspaceId: string, attendanceId: string) {
  const { data: row } = await admin.from("hr_attendance").update({ in_notified_at: new Date().toISOString() })
    .eq("id", attendanceId).is("in_notified_at", null).not("check_in", "is", null)
    .select("employee_id, date, check_in, shift_id").maybeSingle();
  if (!row) return; // already told, or not clocked in
  const { data: emp } = await admin.from("hr_employees").select("user_id").eq("id", row.employee_id).maybeSingle();
  const t = await leaveTime(admin, workspaceId, row.employee_id, row.date, row.check_in, row.shift_id);
  await notifyUsers(admin, workspaceId, [emp?.user_id], {
    type: "event_reminder", title: `You logged in at ${timeIST(row.check_in)}`,
    body: t.halfDay
      ? `Estimated clock-out: ${timeIST(t.at.toISOString())}. If the CEO gave you permission, it's ${timeIST(t.fullDay.toISOString())} (9 hours after you logged in).`
      : `Estimated clock-out: ${timeIST(t.at.toISOString())}.`,
    // The bell shows a "Half Day" badge for this one.
    entity_type: t.halfDay ? "attendance_half_day" : "attendance", entity_id: attendanceId,
  }).catch(() => {});
}

const LEAVE_LINES = [
  "Leave now, or stay here forever.",
  "Your chair is asking for a break. Time to go home.",
  "The office will survive without you till tomorrow. Go!",
  "Work is done, your bed misses you.",
  "Shut the laptop before it adopts you.",
];

/** "Leave now, or stay here forever": once, when the full day is done and they haven't clocked out. */
export async function sendClockOutNotice(admin: SupabaseClient, workspaceId: string, employeeId: string, userId: string, date: string) {
  const { data: a } = await admin.from("hr_attendance").select("id, check_in, check_out, shift_id, out_notified_at")
    .eq("employee_id", employeeId).eq("date", date).maybeSingle();
  if (!a?.check_in || a.check_out || a.out_notified_at) return false;
  const t = await leaveTime(admin, workspaceId, employeeId, date, a.check_in, a.shift_id);
  if (Date.now() < t.at.getTime()) return false;
  const { data: claimed } = await admin.from("hr_attendance").update({ out_notified_at: new Date().toISOString() })
    .eq("id", a.id).is("out_notified_at", null).is("check_out", null).select("id").maybeSingle();
  if (!claimed) return false;
  const line = LEAVE_LINES[Math.floor(Math.random() * LEAVE_LINES.length)];
  await notifyUsers(admin, workspaceId, [userId], {
    type: "event_reminder", title: line,
    body: "Your day is done. Clock out before you go.",
    entity_type: "attendance", entity_id: a.id,
  }).catch(() => {});
  return true;
}
