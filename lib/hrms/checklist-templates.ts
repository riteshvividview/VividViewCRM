// Keka-style default templates applied to an employee in one click.
export const TEMPLATES: Record<"onboarding" | "offboarding", { title: string; owner: string; offsetDays: number }[]> = {
  onboarding: [
    { title: "Send offer letter & collect acceptance", owner: "hr", offsetDays: -7 },
    { title: "Collect ID, PAN, Aadhaar & bank details", owner: "employee", offsetDays: 0 },
    { title: "Create email & system accounts", owner: "it", offsetDays: 0 },
    { title: "Issue laptop and ID card", owner: "it", offsetDays: 0 },
    { title: "Assign shift & leave policy", owner: "hr", offsetDays: 0 },
    { title: "Team introduction & buddy assignment", owner: "manager", offsetDays: 1 },
    { title: "Policy handbook acknowledgement", owner: "employee", offsetDays: 3 },
    { title: "30-day check-in", owner: "manager", offsetDays: 30 },
  ],
  offboarding: [
    { title: "Accept resignation & confirm last working day", owner: "hr", offsetDays: 0 },
    { title: "Knowledge transfer / handover", owner: "manager", offsetDays: 0 },
    { title: "Recover laptop, ID card & assets", owner: "it", offsetDays: 0 },
    { title: "Revoke system & email access", owner: "it", offsetDays: 0 },
    { title: "Exit interview", owner: "hr", offsetDays: 0 },
    { title: "Full & final settlement", owner: "finance", offsetDays: 15 },
    { title: "Issue relieving & experience letter", owner: "hr", offsetDays: 15 },
  ],
};
