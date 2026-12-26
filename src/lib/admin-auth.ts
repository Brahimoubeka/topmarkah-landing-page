// Emails restricted to viewing, editing, and exporting Orders only.
export const ORDERS_ONLY_EMAILS = new Set<string>([
  'topmarkahwomen@gmail.com',
])

export function isOrdersOnlyEmail(email?: string | null): boolean {
  if (!email) return false
  return ORDERS_ONLY_EMAILS.has(email.trim().toLowerCase())
}
