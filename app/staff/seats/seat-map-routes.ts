import { LEAD_CLASSES, type LeadClass } from "@/lib/services/leads"

// The addresses of the class page and the stream page (#581, the seat map).

/** "FORM 1" as it sits in an address: form-1. */
export function classSlug(className: LeadClass): string {
  return className.toLowerCase().replace(/\s+/g, "-")
}

export function classFromSlug(slug: string): LeadClass | null {
  return LEAD_CLASSES.find((each) => classSlug(each) === slug) ?? null
}

export const classHref = (year: number, className: LeadClass) => `/staff/seats/${year}/${classSlug(className)}`
export const streamHref = (year: number, className: LeadClass, streamId: string) => `${classHref(year, className)}/${streamId}`

/** A stream's short name, without who it takes: "FORM 1 C", or the class alone. */
export const shortStreamName = (className: LeadClass, label: string) => (label ? `${className} ${label}` : className)
