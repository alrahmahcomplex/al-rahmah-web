import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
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

test("a shorter, unrelated domain compares its own shorter length", () => {
  const html = templateForDomain(read("recovery"), "example.org");
  const length = "https://agents.example.org/".length;

  assert.equal(length, 27);
  assert.ok(html.includes(`{{ if ge (len .RedirectTo) ${length} }}`));
  assert.ok(html.includes(`{{ if eq (slice .RedirectTo 0 ${length}) "https://portal.example.org/" }}`));
  assert.ok(!html.includes(SCHOOL_DOMAIN));
});

test("a domain that is only the end of the school's own leaves none of the school's hosts behind", () => {
  assert.ok(!templateForDomain(read("invite"), "or.tz").includes(SCHOOL_DOMAIN));
  assert.throws(() => templateForDomain(`${read("invite")}<a href="https://${SCHOOL_DOMAIN}/apply">x</a>`, "or.tz"), /update it/);
});

const script = fileURLToPath(new URL("./email-templates-for-domain.mjs", import.meta.url));

test("the command writes both templates, lower-casing the domain", () => {
  const folder = mkdtempSync(join(tmpdir(), "email-templates-"));
  try {
    const out = execFileSync(process.execPath, [script, " Demo.AlRahmahComplex.or.tz ", join(folder, "out")], { encoding: "utf8" });
    for (const name of TEMPLATES) {
      const path = join(folder, "out", `${name}.html`);
      assert.ok(out.includes(path));
      assert.equal(readFileSync(path, "utf8"), templateForDomain(read(name), DEMO));
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("the command writes nothing when it is given a bad domain or no folder", () => {
  const folder = mkdtempSync(join(tmpdir(), "email-templates-"));
  try {
    const bad = spawnSync(process.execPath, [script, "https://demo.alrahmahcomplex.or.tz", join(folder, "out")], { encoding: "utf8" });
    assert.notEqual(bad.status, 0);
    assert.match(bad.stderr, /not a domain name/);
    assert.ok(!existsSync(join(folder, "out")));

    const missing = spawnSync(process.execPath, [script, DEMO], { encoding: "utf8" });
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /Usage:/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
