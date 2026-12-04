import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { alwaysJobs, classifyChanges, determineScope, gateErrors, parseNameStatus, pushJobs, runtimeJobs } from "./ci-scope.mjs";

test("ordinary docs and policy docs use document checks without runtime jobs", () => {
  for (const path of ["README.md", "CHANGELOG.md", "CONTEXT.md", "AGENTS.md", "CLAUDE.md", "docs/agents/workflow.md", "docs/adr/0001.md"]) {
    assert.equal(classifyChanges([{ status: "M", paths: [path] }]).fullSuite, false, path);
  }
});

test("code, schema, dependencies, CI and unfamiliar paths require the full suite", () => {
  for (const path of ["app/page.tsx", "supabase/migrations/20261103000000.sql", "package.json", "package-lock.json", ".github/workflows/ci.yml", "scripts/ci-scope.mjs", "docs/example.ts", "app/README.md", "unknown.md"]) {
    assert.equal(classifyChanges([{ status: "M", paths: [path] }]).fullSuite, true, path);
  }
  assert.equal(classifyChanges([{ status: "M", paths: ["README.md"] }, { status: "M", paths: ["proxy.ts"] }]).fullSuite, true);
});

test("NUL parsing preserves unusual names and both sides of renames", () => {
  const changes = parseNameStatus("R100\0app/old.ts\0docs/new.md\0M\0docs/name with\na tab\t.md\0");
  assert.deepEqual(changes, [
    { status: "R100", paths: ["app/old.ts", "docs/new.md"] },
    { status: "M", paths: ["docs/name with\na tab\t.md"] },
  ]);
  assert.equal(classifyChanges(changes).fullSuite, true);
  assert.equal(classifyChanges(parseNameStatus("R100\0docs/old.md\0docs/new.md\0")).fullSuite, false);
});

test("empty diffs, type changes and malformed records never grant a shortcut", () => {
  assert.equal(classifyChanges([]).fullSuite, true);
  assert.equal(classifyChanges([{ status: "T", paths: ["README.md"] }]).fullSuite, true);
  for (const output of ["M\0README.md", "R100\0README.md\0", "?\0README.md\0"]) {
    assert.throws(() => parseNameStatus(output));
  }
});

test("a runtime change after hundreds of documents is still inspected", () => {
  const docs = Array.from({ length: 350 }, (_, index) => `M\0docs/page-${index}.md\0`).join("");
  const changes = parseNameStatus(`${docs}M\0lib/services/admissions.ts\0`);
  assert.equal(changes.length, 351);
  assert.equal(classifyChanges(changes).fullSuite, true);
});

function fixture(t) {
  const parent = resolve(tmpdir());
  const cwd = mkdtempSync(join(parent, "alrahmah-ci-scope-"));
  t.after(() => {
    if (dirname(resolve(cwd)) !== parent || !cwd.startsWith(join(parent, "alrahmah-ci-scope-"))) throw new Error("Unsafe fixture cleanup path");
    rmSync(cwd, { recursive: true, force: true });
  });
  const git = (...args) => execFileSync("git", ["-c", "user.name=CI scope test", "-c", "user.email=ci@example.invalid", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const write = (path, content) => {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), content);
  };
  const commit = () => { git("add", "."); git("commit", "-m", "Fixture"); return git("rev-parse", "HEAD"); };
  git("init", "-b", "main");
  write("README.md", "Initial\n");
  const initial = commit();
  return { cwd, git, write, commit, initial };
}

test("pull requests compare merge-base to head, excluding unrelated base changes", (t) => {
  const repo = fixture(t);
  repo.git("checkout", "-b", "docs");
  repo.write("README.md", "Improved\n");
  const head = repo.commit();
  repo.git("checkout", "main");
  repo.write("app/page.tsx", "base branch code\n");
  const target = repo.commit();
  const result = determineScope({ cwd: repo.cwd, eventName: "pull_request", event: { pull_request: { base: { sha: target }, head: { sha: head } } } });
  assert.equal(result.fullSuite, false);
  assert.equal(result.base, repo.initial);
  assert.equal(result.head, head);
  assert.deepEqual(result.documents, ["README.md"]);
});

test("pushes inspect every commit between before and after", (t) => {
  const repo = fixture(t);
  repo.write("app/page.tsx", "runtime change\n");
  repo.commit();
  repo.write("README.md", "docs followup\n");
  const head = repo.commit();
  assert.equal(determineScope({ cwd: repo.cwd, eventName: "push", event: { before: repo.initial, after: head } }).fullSuite, true);
});

test("a push runs the full suite even when only documents changed, and a pull request with the same change does not", (t) => {
  const repo = fixture(t);
  repo.write("README.md", "Improved\n");
  repo.write("docs/agents/workflow.md", "A guide\n");
  const head = repo.commit();
  const push = determineScope({ cwd: repo.cwd, eventName: "push", event: { before: repo.initial, after: head } });
  assert.equal(push.fullSuite, true);
  assert.deepEqual(push.documents.sort(), ["README.md", "docs/agents/workflow.md"]);
  assert.match(push.reason, /push to main always runs the full suite/);
  const pullRequest = determineScope({ cwd: repo.cwd, eventName: "pull_request", event: { pull_request: { base: { sha: repo.initial }, head: { sha: head } } } });
  assert.equal(pullRequest.fullSuite, false);
});

test("the skeleton outline spec runs for a change to a staff page, the kit or the spec, and for every push", (t) => {
  for (const path of [
    "app/staff/fees/fees.css", "app/staff/(home)/page.tsx", "app/globals.css", "app/(agents)/agents.css", "components/kit/kit.css", "components/icons/index.ts", "e2e/skeleton-outline.spec.ts", "e2e/skeleton-routes.ts",
    "supabase/seeds/80_closure.sql", "package.json", "package-lock.json", "next.config.ts", "playwright.config.ts", "e2e/staff-test.ts", "e2e/log-in.ts", "tests/support/db.ts",
  ]) {
    assert.equal(classifyChanges([{ status: "M", paths: [path] }]).skeletonOutline, true, path);
  }
  for (const path of ["app/apply/page.tsx", "lib/services/fees.ts", "e2e/fees-seats.spec.ts", "supabase/migrations/20261204000000.sql", "README.md", "tests/unit/kit.test.tsx"]) {
    assert.equal(classifyChanges([{ status: "M", paths: [path] }]).skeletonOutline, false, path);
  }
  // A staff page moved out of app/staff still counts, from either side of the rename.
  assert.equal(classifyChanges([{ status: "R100", paths: ["app/staff/old.tsx", "app/other/old.tsx"] }]).skeletonOutline, true);

  const repo = fixture(t);
  repo.write("lib/other.ts", "export const value = 1;\n");
  const head = repo.commit();
  const pullRequest = determineScope({ cwd: repo.cwd, eventName: "pull_request", event: { pull_request: { base: { sha: repo.initial }, head: { sha: head } } } });
  assert.equal(pullRequest.fullSuite, true);
  assert.equal(pullRequest.skeletonOutline, false);
  assert.equal(determineScope({ cwd: repo.cwd, eventName: "push", event: { before: repo.initial, after: head } }).skeletonOutline, true);
  assert.equal(determineScope({ cwd: repo.cwd, eventName: "schedule", event: {} }).skeletonOutline, true);
  assert.equal(determineScope({ cwd: repo.cwd, eventName: "pull_request", event: {} }).skeletonOutline, true);
});

test("renaming code to Markdown still requires runtime checks", (t) => {
  const repo = fixture(t);
  repo.write("source.ts", "export const value = 1;\n");
  const before = repo.commit();
  repo.git("mv", "source.ts", "README.md.bak");
  repo.git("mv", "README.md", "CONTEXT.md");
  repo.git("mv", "README.md.bak", "README.md");
  const after = repo.commit();
  assert.equal(determineScope({ cwd: repo.cwd, eventName: "push", event: { before, after } }).fullSuite, true);
});

test("missing, zero, inaccessible and unsupported comparisons fail safe", (t) => {
  const repo = fixture(t);
  for (const before of [undefined, "0".repeat(40), "f".repeat(40), "--help"]) {
    const result = determineScope({ cwd: repo.cwd, eventName: "push", event: { before, after: repo.initial } });
    assert.equal(result.fullSuite, true);
    assert.equal(result.documents, null);
  }
  assert.equal(determineScope({ cwd: repo.cwd, eventName: "workflow_dispatch", event: {} }).fullSuite, true);
});

// A pull request's outcomes: the always jobs succeed, the runtime jobs get
// `result`, and the push jobs are skipped unless `pushResult` says otherwise.
function needs(fullSuite, result, pushResult = "skipped") {
  return {
    scope: { result: "success", outputs: { full_suite: fullSuite } },
    ...Object.fromEntries(alwaysJobs.map((job) => [job, { result: "success" }])),
    ...Object.fromEntries(runtimeJobs.map((job) => [job, { result }])),
    ...Object.fromEntries(pushJobs.map((job) => [job, { result: pushResult }])),
  };
}

test("the gate's job list matches the workflow's gate job", () => {
  const workflow = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  const gate = workflow.slice(workflow.indexOf("\n  complete:"));
  const listed = gate.match(/^    needs: \[([^\]]+)\]$/m)[1].split(",").map((job) => job.trim());
  assert.deepEqual(listed, ["scope", ...alwaysJobs, ...runtimeJobs, ...pushJobs]);
  for (const job of [...alwaysJobs, ...runtimeJobs, ...pushJobs]) assert.match(workflow, new RegExp(`^  ${job}:$`, "m"), job);
});

test("completion gate accepts only the expected successful or skipped jobs", () => {
  const pr = "pull_request";
  assert.deepEqual(gateErrors(needs("true", "success"), pr), []);
  assert.deepEqual(gateErrors(needs("false", "skipped"), pr), []);
  for (const job of [...alwaysJobs, ...runtimeJobs, ...pushJobs]) {
    const missing = needs("true", "success");
    delete missing[job];
    assert.notEqual(gateErrors(missing, pr).length, 0, `${job} missing`);
  }
  assert.notEqual(gateErrors({ ...needs("true", "success"), extra: { result: "success" } }, pr).length, 0);
  // A job that runs for every change may never be skipped, even for documents.
  for (const job of alwaysJobs) {
    for (const fullSuite of ["true", "false"]) {
      const state = needs(fullSuite, fullSuite === "true" ? "success" : "skipped");
      state[job].result = "skipped";
      assert.notEqual(gateErrors(state, pr).length, 0, `${job} skipped`);
    }
  }
  for (const fullSuite of ["true", "false"]) {
    for (const job of ["scope", ...alwaysJobs, ...runtimeJobs, ...pushJobs]) {
      for (const result of ["failure", "cancelled"]) {
        const state = needs(fullSuite, fullSuite === "true" ? "success" : "skipped");
        state[job].result = result;
        assert.notEqual(gateErrors(state, pr).length, 0);
      }
    }
  }
  assert.notEqual(gateErrors(needs("true", "skipped"), pr).length, 0);
  assert.notEqual(gateErrors(needs("false", "success"), pr).length, 0);
  assert.notEqual(gateErrors(needs("", "success"), pr).length, 0);
  assert.notEqual(gateErrors({}, pr).length, 0);
});

test("the caches job must succeed on a push to main and be skipped for every other event", () => {
  assert.deepEqual(gateErrors(needs("true", "success", "success"), "push"), []);
  for (const result of ["skipped", "failure", "cancelled"]) {
    assert.match(gateErrors(needs("true", "success", result), "push").join("\n"), /caches: expected success/, result);
  }
  // It saves a cache, so it must not run where a cache may not be saved.
  for (const eventName of ["pull_request", "schedule", "workflow_dispatch", "merge_group", undefined]) {
    assert.deepEqual(gateErrors(needs("true", "success"), eventName), [], String(eventName));
    assert.match(gateErrors(needs("true", "success", "success"), eventName).join("\n"), /caches: expected skipped/, String(eventName));
  }
});
