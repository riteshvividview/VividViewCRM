/** Questions the developer asks the CEO (developer console → HRMS Questions tab). */
export const QUESTIONS_FEATURE = "ceo_questions";

export interface Question {
  id: string;
  question: string;
  details: string | null;
  kind: "choice" | "text";
  options: string[];
  allow_other: boolean;
  status: "open" | "answered" | "closed";
  answer: string | null;
  note: string | null;
  answered_at: string | null;
  answered_by_name?: string | null;
  created_at: string;
}

export const QUESTION_COLUMNS = "id, question, details, kind, options, allow_other, status, answer, note, answered_by, answered_at, created_at";
