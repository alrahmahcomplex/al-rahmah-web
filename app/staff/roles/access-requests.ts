import { PERMISSION_NEEDS, SUPER_ADMIN_ONLY_PERMISSIONS, type Permission } from "@/lib/permissions"
import { tanzaniaClock, tanzaniaDayMonth, tanzaniaToday } from "@/lib/school-calendar"

// Staff and roles' side of access requests (#619): what someone who manages
// a role may give it, and how a waiting request reads on its card.

// The permissions someone may give `role`: those their own role holds,
// leaving out a box that would select or clear one it doesn't
// (PERMISSION_NEEDS); the role keeps the boxes left out. A head of one school
// gives only that school. The Super Admin gives every permission, and is
// the only one who sees a Super-Admin-only box such as Delete records (#644
// decision 1). The database checks the saved set.
export function givablePermissions(
  shown: readonly Permission[],
  viewer: { superAdmin: boolean; permissions: readonly Permission[] },
  role: readonly Permission[],
): Permission[] {
  if (viewer.superAdmin) return [...shown]
  const holds = (permission: Permission) => viewer.permissions.includes(permission)
  return shown.filter((permission) => {
    if (SUPER_ADMIN_ONLY_PERMISSIONS.includes(permission)) return false
    const needed = PERMISSION_NEEDS[permission]
    const clears = role.filter((held) => PERMISSION_NEEDS[held] === permission)
    return holds(permission) && (!needed || holds(needed)) && clears.every(holds)
  })
}

// "today 09:14", or "2 Dec 09:14" for an earlier day, in Tanzania time.
export function askedWhen(at: string, now: Date = new Date()): string {
  const asked = new Date(at)
  const clock = tanzaniaClock(asked)
  if (tanzaniaToday(asked) === tanzaniaToday(now)) return `today ${clock}`
  return `${tanzaniaDayMonth(asked)} ${clock}`
}

// The Add buttons a request's card shows: what it asks for that the role's
// boxes don't show selected yet and the reader can give, in the order the
// boxes are listed. `selected` when every permission it asks for is selected.
export function requestAdds(
  needs: readonly Permission[],
  shown: readonly Permission[],
  givable: readonly Permission[],
): { adds: Permission[]; selected: boolean } {
  return {
    adds: givable.filter((permission) => needs.includes(permission) && !shown.includes(permission)),
    selected: needs.every((permission) => shown.includes(permission)),
  }
}
