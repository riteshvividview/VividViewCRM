export interface PayOptions {
  attendance: boolean;
  unpaid: boolean;
  wfh: boolean;
  from: string;
  inactiveReviews?: Record<string, string>;
  service?: Record<string, { stamp: string; decision: "settled" | "include"; reason: string }>;
  exclusions?: Record<string, string>;
  gaps?: Record<string, Record<string, { decision: "absent" | "paid"; reason: string }>>;
  wfhReviews?: Record<string, string>;
  adjustments: Record<string, { amount: number; reason: string }>;
}
export const defaultPayOptions: PayOptions = {
  attendance: true,
  unpaid: true,
  wfh: true,
  from: "",
  adjustments: {},
};
