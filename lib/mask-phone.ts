// Masks a stored Tanzanian number for screens that show which phone a
// message went to: the Discount code's self-confirm and the Home activity
// log's proof sheet. `maskLogin` uses a different look for sign-in.

/** "+255712345214" → "07•• ••• 214"; null for anything but +255 and nine digits. */
export function maskPhone(phone: string): string | null {
  if (!/^\+255\d{9}$/.test(phone)) return null
  const local = `0${phone.slice(4)}`
  return `${local.slice(0, 2)}•• ••• ${local.slice(-3)}`
}
