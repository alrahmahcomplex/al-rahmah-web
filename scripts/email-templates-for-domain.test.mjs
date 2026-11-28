import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { SCHOOL_DOMAIN, TEMPLATES, templateForDomain } from "./email-templates-for-domain.mjs";

const read = (name) => readFileSync(new URL(`../supabase/templates/${name}.html`, import.meta.url), "utf8");
const DEMO = "demo.alrahmahcomplex.or.tz";

for (const name of TEMPLATES) {
  test(`${name}: the school's own domain gives the template back unchanged`, () => {
    assert.equal(templateForDomain(read(name), SCHOOL_DOMAIN), read(name));
  });

  test(`${name}: a demo copy names the demo hosts and compares their full length`, () => {
    const html = templateForDomain(read(name), DEMO);
    const length = "https://agents.demo.alrahmahcomplex.or.tz/".length;

    assert.equal(length, 42);
    for (const host of ["agents", "portal"]) {
      assert.ok(html.includes(`{{ if eq .RedirectTo "https://${host}.${DEMO}" }}{{ $signInOrigin = "https://${host}.${DEMO}" }}`));
      assert.ok(html.includes(`{{ if eq (slice .RedirectTo 0 ${length}) "https://${host}.${DEMO}/" }}{{ $signInOrigin = "https://${host}.${DEMO}" }}`));
      assert.ok(!html.includes(`https://${host}.${SCHOOL_DOMAIN}`));
    }
    assert.ok(html.includes(`{{ if ge (len .RedirectTo) ${length} }}`));
    assert.ok(!html.includes("0 37)"));
    assert.ok(!html.replaceAll(DEMO, "").includes(SCHOOL_DOMAIN));
  });

  test(`${name}: only the host line changes`, () => {
    const before = read(name).split("\n");
    const after = templateForDomain(read(name), DEMO).split("\n");

    assert.equal(after.length, before.length);
    const changed = before.flatMap((line, index) => (line === after[index] ? [] : [index]));
    assert.equal(changed.length, 1);
    assert.ok(before[changed[0]].startsWith("{{ $signInOrigin := .SiteURL }}"));
    // The version marker on the second line stays, so the hosted editor can be checked against the repo.
    assert.equal(after[1], before[1]);
  });
}

test("a value that is not a domain name is refused", () => {
  for (const domain of ["", "https://demo.alrahmahcomplex.or.tz", "demo.alrahmahcomplex.or.tz/", "localhost", "demo alrahmahcomplex.or.tz"]) {
    assert.throws(() => templateForDomain(read("invite"), domain), /not a domain name/);
  }
});

test("a template that changed shape is refused instead of half-converted", () => {
  assert.throws(() => templateForDomain(read("invite").replaceAll("0 37)", "0 38)"), DEMO), /update this script/);
  assert.throws(() => templateForDomain(`${read("invite")}<a href="https://${SCHOOL_DOMAIN}/apply">x</a>`, DEMO), /update it/);
});
