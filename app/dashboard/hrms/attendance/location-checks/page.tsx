import { redirect } from "next/navigation";

/** Location checks now live in Attendance, Locations tab. */
export default function LocationChecksPage() {
  redirect("/dashboard/hrms/attendance?tab=locations");
}
