import type { TablePage } from "@/lib/table-page"

// A made-up page on the standard table's shared parts (#815): no year, a
// phone that needs a permission to take out, money, and a list only a link opens.

export type Contact = { name: string; phone: string | null; paid: number | null; status: string; batch: string }

export const CONTACTS: Contact[] = [
  { name: "SAMPLE ONE", phone: "+255700000001", paid: 5000, status: "Active", batch: "a" },
  { name: "SAMPLE TWO", phone: "+255700000002", paid: null, status: "Retired", batch: "a" },
  { name: "SAMPLE THREE", phone: null, paid: 7000, status: "Active", batch: "b" },
]

export const CONTACTS_TABLE: TablePage<Contact> = {
  key: "contacts",
  title: "Contacts",
  nouns: ["contact", "contacts"],
  columns: [
    { key: "name", label: "Name", type: "text", value: (row) => row.name, always: true },
    { key: "phone", label: "Phone", type: "text", value: (row) => row.phone, noneLabel: "No phone", needs: "leads.export" },
    { key: "paid", label: "Paid", type: "number", value: (row) => row.paid, written: (amount) => `TZS ${amount}` },
    { key: "status", label: "Status", type: "choice", value: (row) => row.status, options: ["Active", "Paused", "Retired"] },
  ],
  matches: (row, terms) => terms.every((term) => row.name.toLowerCase().includes(term)),
  order: (a, b) => a.name.localeCompare(b.name),
  pageFilters: [{ param: "batch", read: (value) => (value === "a" || value === "b" ? value : null), passes: (row, batch) => row.batch === batch, words: (batch) => `Batch ${batch}` }],
}
