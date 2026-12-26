"use client";

import { useEmployeeScope } from "@/components/hrms/employee-scope";

import { ResourceManager, StatusPill, fmtDate, empName, type Row, type Me } from "@/components/hrms/resource-manager";
import { LeaveNav } from "@/components/hrms/leave-nav";

const STATUSES = [{ value: "pending", label: "Pending" }, { value: "approved", label: "Approved" }, { value: "rejected", label: "Rejected" }];
const ownPending = (r: Row, me: Me) => r.status === "pending" && r.employee_id === me.employeeId;
const cutText = (r: Row) => (r.cut_percent == null ? "Usual cut" : Number(r.cut_percent) === 0 ? "No cut" : `${Number(r.cut_percent)}% cut`);
const days = (r: Row) => Math.round((Date.parse(String(r.to_date)) - Date.parse(String(r.from_date))) / 86400000) + 1;

export default function WfhPage() {
  const person=useEmployeeScope();
  return (
    <>{!person && <LeaveNav />}<ResourceManager
      resource="wfh-requests"
      title="Work from home"
      subtitle="Ask before working from home. A day worked from home is paid with a cut set by the CEO, unless the request is approved with no cut. Clock in from the app on those days."
      singular="Work from home request"
      tabs={{ field: "status", options: STATUSES }}
      canEdit={(r, me) => (!!me.canDecide && r.employee_id!==me.employeeId) || ownPending(r, me)}
      canDelete={(r, me) => (me.isHR && r.status !== "approved") || ownPending(r, me)}
      fields={[
        { name: "employee_id", label: "Employee", type: "employee", hrOnly: true },
        { name: "from_date", label: "First day", type: "date", required: true },
        { name: "to_date", label: "Last day", type: "date", required: true },
        { name: "reason", label: "Reason", type: "textarea" },
        { name: "cut_percent", label: "Pay cut % for these days (empty = usual cut, 0 = no cut)", type: "number", hrOnly: true },
      ]}
      columns={[
        { key: "employee", label: "Employee", render: (r) => empName(r) },
        { key: "from_date", label: "Dates", render: (r) => (r.from_date === r.to_date ? fmtDate(r.from_date) : `${fmtDate(r.from_date)} to ${fmtDate(r.to_date)}`) },
        { key: "days", label: "Days", render: (r) => days(r) },
        { key: "reason", label: "Reason", className: "hidden md:table-cell max-w-xs truncate" },
        { key: "cut_percent", label: "Pay", render: cutText },
        { key: "status", label: "Status", render: (r) => <StatusPill value={r.status} /> },
      ]}
      actions={[
        { label: "Approve", variant: "default", patch: { status: "approved" }, show: (r, me) => !!me.canDecide && r.status === "pending" && r.employee_id !== me.employeeId },
        { label: "Approve, no cut", patch: { status: "approved", cut_percent: 0 }, show: (r, me) => !!me.canDecide && r.status === "pending" && r.employee_id !== me.employeeId },
        { label: "Reject", patch: { status: "rejected" }, show: (r, me) => !!me.canDecide && r.status === "pending" && r.employee_id !== me.employeeId },
      ]}
    /></>
  );
}
