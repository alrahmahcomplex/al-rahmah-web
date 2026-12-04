// Check-in now redirects to Home (#323). Nothing shows meanwhile, so Home's
// skeleton never flashes before the redirect. It sits in a route group so it
// wraps only this page: Register students and a family's check-in show
// their own loading states (#510).
export default function Loading() {
  return null
}
