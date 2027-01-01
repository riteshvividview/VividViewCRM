import type { SupabaseClient } from "@supabase/supabase-js";
import { getActiveShift, getShiftById, lateIsHalfDay, timeToMinutes, tsToISTMinutes } from "./helpers";

const timeIST = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

/** The day's shift (their own, or the default). */
const dayShift = async (admin: SupabaseClient, workspaceId: string, employeeId: string, date: string, shiftId?: string | null) =>
  (shiftId && (await getShiftById(admin, shiftId))) || (await getActiveShift(admin, workspaceId, employeeId, date));

/**
 * When someone can leave. On time: the later of the shift end (6:45 pm) and clock-in + the full day (9 hours),
 * so coming in early never means leaving early.
 * After the grace period (10:15 for the 9:45 shift) it is a half day, so they can leave when the shift ends (6:45 pm).
 */
export async function leaveTime(admin: SupabaseClient, workspaceId: string, employeeId: string, date: string, checkIn: string, shiftId?: string | null) {
  const shift = await dayShift(admin, workspaceId, employeeId, date, shiftId);
  const fullDay = new Date(new Date(checkIn).getTime() + Number(shift?.full_day_threshold_minutes ?? 540) * 60000);
  if (!shift || shift.is_flexible || shift.is_night_shift) return { at: fullDay, halfDay: false, fullDay };
  const late = tsToISTMinutes(checkIn) > timeToMinutes(shift.start_time) + Number(shift.grace_period_minutes ?? 0);
  const end = new Date(`${date}T${String(shift.end_time).slice(0, 5)}:00+05:30`);
  if (!late) {
    const at = lateIsHalfDay(date) && end > fullDay ? end : fullDay;
    return { at, halfDay: false, fullDay: at };
  }
  return { at: end, halfDay: true, fullDay };
}

/** The "You logged in" message is now a popup in the app (attendance-nudges.tsx), not a bell notification. */
export async function sendClockInNotice(_admin: SupabaseClient, _workspaceId: string, _attendanceId: string) {}
