import { INTERVIEW_COLUMNS, type ColumnKey } from "./board"

// The Interviews columns' names and what each says when it is empty, by key,
// for edit mode and Import. They are written once, on the columns (board.ts).

export const COLUMN_LABELS = Object.fromEntries(INTERVIEW_COLUMNS.map(({ key, label }) => [key, label])) as Record<ColumnKey, string>

/** What an empty cell says on screen and on paper. */
export const NONE_WORDS: Partial<Record<ColumnKey, string>> = Object.fromEntries(INTERVIEW_COLUMNS.flatMap(({ key, noneLabel }) => (noneLabel === undefined ? [] : [[key, noneLabel]])))
