// The request screens the new shell's bell stands for (#322): a staff
// member who may open one of them sees the bell, and its pip counts the
// requests Pending there. Owner, 2026-11-11: the bell is the only place a
// count shows, "so that the Manager can Know there's a new request".
// Staff and roles is where access requests are answered (#619).
export const BELL_SCREENS: readonly string[] = ["/staff/discounts", "/staff/reopenings", "/staff/roles"]
