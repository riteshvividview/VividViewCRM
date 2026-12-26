// Older forms may echo the entire settled record. Never replay a settlement to edit notes.
export function settledExitNotes(existing: Record<string, unknown>, patch: Record<string, unknown>) {
  const notes: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (key === "updated_at") continue;
    if (key === "reason" || key === "exit_interview_notes") {
      if (value !== existing[key]) notes[key] = value;
      continue;
    }
    if (
      key === "fnf_amount" &&
      typeof value === "string" &&
      /^\d+(\.\d+)?$/.test(value) &&
      existing[key] != null &&
      Number(value) === Number(existing[key])
    )
      continue;
    if (value !== existing[key]) return null;
  }
  // A settlement-only command is still a duplicate. An unchanged editor submission is a no-op.
  if (
    !Object.keys(notes).length &&
    "fnf_status" in patch &&
    !("reason" in patch || "exit_interview_notes" in patch || "status" in patch)
  )
    return null;
  return notes;
}
