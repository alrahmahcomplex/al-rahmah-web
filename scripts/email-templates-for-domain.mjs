// The invite and recovery email templates for a copy of the site on another
// base domain (the demo sites, docs/agents/hosted-services.md).
//
// supabase/templates/*.html name the school's own portal and agents hosts,
// because Supabase's templates can't read the app's settings. A second
// Supabase project serving another base domain needs the same templates with
// its own hosts. This writes them; paste the result into that project's
// Authentication > Email Templates. The files in supabase/templates stay the
// source of truth: run this again whenever they change.
//
//   node scripts/email-templates-for-domain.mjs demo.alrahmahcomplex.or.tz <folder>

import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

export const SCHOOL_DOMAIN = "alrahmahcomplex.or.tz"
export const TEMPLATES = ["invite", "recovery"]

const DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/

// "https://agents.<domain>/" and "https://portal.<domain>/" are the same
// length; the template compares that many characters of the redirect address.
const prefixLength = (domain) => `https://agents.${domain}/`.length

/** One template's text with the school's hosts swapped for `domain`'s. */
export function templateForDomain(html, domain) {
  // 246: the longest base that leaves room for "portal." in a 253-character host name.
  if (domain.length > 246 || !DOMAIN.test(domain)) throw new Error(`"${domain}" is not a domain name such as demo.${SCHOOL_DOMAIN}`)

  const from = prefixLength(SCHOOL_DOMAIN)
  const to = prefixLength(domain)
  const lengthChecks = [`(len .RedirectTo) ${from} }}`, `(slice .RedirectTo 0 ${from})`]
  for (const check of lengthChecks) {
    if (!html.includes(check)) throw new Error(`The template no longer holds "${check}"; update this script to match it.`)
  }

  let out = html
  for (const host of ["agents", "portal"]) {
    out = out.replaceAll(`"https://${host}.${SCHOOL_DOMAIN}`, `"https://${host}.${domain}`)
  }
  out = out.replaceAll(lengthChecks[0], `(len .RedirectTo) ${to} }}`).replaceAll(lengthChecks[1], `(slice .RedirectTo 0 ${to})`)

  // Anything else that names the school's domain would still point at the
  // school's site from the copy's emails.
  // The new domain may hold the school's (demo.<school's>); those are its own.
  const elsewhere = domain.includes(SCHOOL_DOMAIN) ? out.replaceAll(domain, "") : out
  if (domain !== SCHOOL_DOMAIN && elsewhere.includes(SCHOOL_DOMAIN)) {
    throw new Error("The template names the school's domain somewhere this script doesn't know; update it.")
  }
  return out
}

function main() {
  const [domain, folder] = process.argv.slice(2)
  if (!domain || !folder) {
    console.error("Usage: node scripts/email-templates-for-domain.mjs <base-domain> <output-folder>")
    process.exit(1)
  }
  const root = join(dirname(fileURLToPath(import.meta.url)), "..")
  // Both converted before either is written, so a template that fails
  // leaves no folder holding one new file and one old.
  const converted = TEMPLATES.map((name) => {
    const html = readFileSync(join(root, "supabase", "templates", `${name}.html`), "utf8")
    return { path: resolve(folder, `${name}.html`), html: templateForDomain(html, domain.trim().toLowerCase()) }
  })
  mkdirSync(folder, { recursive: true })
  for (const { path, html } of converted) {
    writeFileSync(path, html)
    console.log(path)
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
