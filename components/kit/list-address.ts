import { pageAfter } from "@/lib/list-board"

// A list keeps its search, filters, sort, page and open row in the address
// (kit inventory #508, step 4). Used by Applicants, Interviews, Marketing
// Agents and an agent's students; each list keeps its own address builder.

/**
 * Writes a change to the list into the address, with the page the change
 * leads to (`pageAfter`). It replaces the address rather than adding to the
 * history, so Back leaves the list. The list reads its state back from the
 * address.
 */
export function writeListAddress<State extends { page: number }>(state: State, changes: Partial<State>, hrefOf: (next: State) => string): void {
  const page = pageAfter(changes, state.page)
  window.history.replaceState(null, "", hrefOf({ ...state, ...changes, page }))
}
