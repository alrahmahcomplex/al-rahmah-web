// Every test uses its own throwaway repo, a fake `docker` and a fake API port.
// Nothing here touches the real lock, the real database or the real Docker.
import assert from "node:assert/strict"
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import http from "node:http"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "with-db-lock.mjs")
const windows = process.platform === "win32"
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function shim(dir, name, script) {
  mkdirSync(dir, { recursive: true })
  if (windows) writeFileSync(path.join(dir, `${name}.cmd`), `@node "${script}" %*\r\n`)
  // npx looks for the bare name on Windows too.
  writeFileSync(path.join(dir, name), `#!/bin/sh\nexec node "${script}" "$@"\n`)
  chmodSync(path.join(dir, name), 0o755)
}

// A repo with an origin/main, a second worktree, and fakes that write what they did to events.log.
function fixture(t) {
  const base = mkdtempSync(path.join(tmpdir(), "db lock ")) // the space is deliberate
  const repo = path.join(base, "main")
  const branch = path.join(base, "task")
  const events = path.join(base, "events.log")
  const git = (cwd, ...args) => execFileSync("git", args, { cwd, stdio: "pipe" })
  mkdirSync(path.join(repo, "supabase", "migrations"), { recursive: true })
  git(base, "init", "-q", "-b", "main", repo)
  git(repo, "config", "user.email", "test@example.com")
  git(repo, "config", "user.name", "Test")
  git(repo, "config", "commit.gpgsign", "false")
  writeFileSync(path.join(repo, "supabase", "migrations", "1.sql"), "select 1;\n")
  writeFileSync(path.join(repo, "supabase", "config.toml"), 'project_id = "fake"\n[api]\nport = 1\n')
  writeFileSync(path.join(repo, ".gitignore"), "node_modules\n")
  writeFileSync(path.join(repo, "reset.mjs"), `
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs"
const kind = process.argv.includes("--workdir") ? "restore-main" : "reset"
const locked = existsSync(${JSON.stringify(path.join(repo, ".git", "local-supabase.lock"))})
appendFileSync(${JSON.stringify(events)}, kind + (locked ? "\\n" : " WITHOUT THE LOCK\\n"))
const plan = ${JSON.stringify(path.join(base, "failures.json"))}
const failure = existsSync(plan) ? JSON.parse(readFileSync(plan, "utf8")) : {}
if (failure.kind === kind && failure.times > 0) {
  writeFileSync(plan, JSON.stringify({ ...failure, times: failure.times - 1 }))
  if (failure.docker) writeFileSync(${JSON.stringify(path.join(base, "docker.txt"))}, failure.docker)
  console.error(failure.message)
  process.exit(1)
}
`)
  writeFileSync(path.join(repo, "package.json"), JSON.stringify({ name: "fake", scripts: { "db:reset": "node reset.mjs" } }))
  git(repo, "add", "-A")
  git(repo, "commit", "-q", "-m", "start")
  git(repo, "update-ref", "refs/remotes/origin/main", "HEAD")
  git(repo, "worktree", "add", "-q", "-b", "task", branch)
  for (const root of [repo, branch]) shim(path.join(root, "node_modules", ".bin"), "supabase", path.join(repo, "reset.mjs"))

  const bin = path.join(base, "bin")
  const dockerState = path.join(base, "docker.txt")
  writeFileSync(path.join(base, "docker.mjs"), `
import { readFileSync } from "node:fs"
if (process.argv[2] === "ps") process.stdout.write(readFileSync(${JSON.stringify(dockerState)}, "utf8"))
`)
  shim(bin, "docker", path.join(base, "docker.mjs"))
  writeFileSync(dockerState, ["kong", "db", "auth"].map((name) => `supabase_${name}_fake|running|Up (healthy)`).join("\n"))

  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH ?? process.env.Path}` }
  delete env.WITH_DB_LOCK_TOKEN
  if (windows) delete env.Path
  t.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))
  return { base, repo, branch, events, git, env, dockerState, lock: path.join(repo, ".git", "local-supabase.lock") }
}

function start(fx, args, { cwd = fx.repo, env = {} } = {}) {
  const child = spawn(process.execPath, [SCRIPT, "--poll", "100ms", ...args], { cwd, env: { ...fx.env, ...env } })
  let output = ""
  child.stdout.on("data", (data) => (output += data))
  child.stderr.on("data", (data) => (output += data))
  const done = new Promise((resolve) => child.on("close", (code) => resolve({ code, output })))
  return { child, done, output: () => output }
}

async function until(check, what, ms = 15_000) {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`)
    await wait(25)
  }
}

const log = (fx) => (existsSync(fx.events) ? readFileSync(fx.events, "utf8").split("\n").filter(Boolean) : [])
const job = (fx, name, ms, code = 0) => {
  const file = path.join(fx.base, `${name}.mjs`)
  writeFileSync(file, `import { appendFileSync } from "node:fs"
const events = ${JSON.stringify(fx.events)}
appendFileSync(events, "${name} start\\n")
setTimeout(() => { appendFileSync(events, "${name} end\\n"); process.exit(${code}) }, ${ms})`)
  return ["--", "node", file]
}
// A command that ends only when the test says so, so a slow machine cannot change the order.
const heldJob = (fx, name) => {
  const go = path.join(fx.base, `${name}.go`)
  const file = path.join(fx.base, `${name}.mjs`)
  writeFileSync(file, `import { appendFileSync, existsSync } from "node:fs"
const events = ${JSON.stringify(fx.events)}
appendFileSync(events, "${name} start\\n")
setInterval(() => { if (existsSync(${JSON.stringify(go)})) { appendFileSync(events, "${name} end\\n"); process.exit(0) } }, 25)
setTimeout(() => process.exit(9), 60_000)`)
  return { args: ["--", "node", file], finish: () => writeFileSync(go, "") }
}
const FLAKE = "DbSetupError: error running container: exit 1"
const failNext = (fx, kind, times, message, docker) => writeFileSync(path.join(fx.base, "failures.json"), JSON.stringify({ kind, times, message, docker }))
const addMigration = (fx) => writeFileSync(path.join(fx.branch, "supabase", "migrations", "2.sql"), "select 2;\n") // uncommitted

// Windows cannot send SIGINT or SIGTERM to another process, so a preload raises
// the signal inside the helper once the command has started.
async function interrupt(fx, signal, args, cwd = fx.repo) {
  const now = path.join(fx.base, "now")
  rmSync(now, { force: true })
  const preload = path.join(fx.base, "signal.mjs")
  writeFileSync(preload, `import { existsSync } from "node:fs"
const timer = setInterval(() => { if (existsSync(${JSON.stringify(now)})) { clearInterval(timer); process.emit("${signal}", "${signal}") } }, 25)
timer.unref()`)
  const child = spawn(process.execPath, ["--import", pathToFileURL(preload).href, SCRIPT, "--poll", "100ms", ...args, ...job(fx, signal, 20_000)], { cwd, env: fx.env, stdio: "ignore" })
  const done = new Promise((resolve) => child.on("close", resolve))
  await until(() => log(fx).includes(`${signal} start`), "the command")
  writeFileSync(now, "")
  return done
}
const deadPid = () => spawnSync(process.execPath, ["-e", ""]).pid
const holdByHand = (fx, owner, ageMinutes = 0) => {
  mkdirSync(fx.lock)
  if (owner) writeFileSync(path.join(fx.lock, "owner"), `${owner}\n`)
  const when = new Date(Date.now() - ageMinutes * 60_000)
  utimesSync(fx.lock, when, when)
}
async function withApi(fx, t) {
  const server = http.createServer((_, response) => response.writeHead(401).end())
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  t.after(() => server.close())
  const { port } = server.address()
  for (const root of [fx.repo, fx.branch]) writeFileSync(path.join(root, "supabase", "config.toml"), `project_id = "fake"\n[api]\nport = ${port}\n`)
}

describe("with-db-lock", { concurrency: 4, timeout: 170_000 }, () => {
  test("two runs from two worktrees take turns, and the waiter never removes the first one's lock", async (t) => {
    const fx = fixture(t)
    const held = heldJob(fx, "first")
    const first = start(fx, held.args)
    await until(() => log(fx).includes("first start"), "the first run")
    const owner = readFileSync(path.join(fx.lock, "owner"), "utf8")
    assert.match(owner, /^main pid=\d+ worktree=.* started=\d{4}-/)
    const second = start(fx, job(fx, "second", 50), { cwd: fx.branch })
    await until(() => second.output().includes("Waiting."), "the second run to wait")
    await wait(500) // several polls
    assert.equal(readFileSync(path.join(fx.lock, "owner"), "utf8"), owner)
    held.finish()
    assert.deepEqual([(await first.done).code, (await second.done).code], [0, 0])
    assert.deepEqual(log(fx), ["first start", "first end", "second start", "second end"])
    assert.equal(existsSync(fx.lock), false)
  })

  test("a waiter that times out leaves the other session's lock in place", async (t) => {
    const fx = fixture(t)
    holdByHand(fx, "#1 other-branch")
    const result = await start(fx, ["--timeout", "400ms", ...job(fx, "never", 0)]).done
    assert.equal(result.code, 75)
    assert.match(result.output, /#1 other-branch/)
    assert.deepEqual(log(fx), [])
    assert.equal(readFileSync(path.join(fx.lock, "owner"), "utf8"), "#1 other-branch\n")
  })

  test("a failing command releases the lock and passes its exit code on", async (t) => {
    const fx = fixture(t)
    const result = await start(fx, job(fx, "broken", 0, 7)).done
    assert.equal(result.code, 7)
    assert.equal(existsSync(fx.lock), false)
  })

  test("a dead holder's lock is cleared once, even with several waiters", async (t) => {
    const fx = fixture(t)
    holdByHand(fx, `gone pid=${deadPid()} worktree=x started=y`)
    const runs = ["a", "b", "c", "d"].map((name) => start(fx, job(fx, name, 150)))
    for (const run of runs) assert.equal((await run.done).code, 0, run.output())
    const lines = log(fx)
    assert.equal(lines.length, 8)
    for (let i = 0; i < 8; i += 2) assert.equal(lines[i].split(" ")[0], lines[i + 1].split(" ")[0], `overlap: ${lines}`)
    assert.equal(runs.filter((run) => run.output().includes("Cleared an abandoned lock")).length, 1)
    assert.equal(existsSync(fx.lock), false)
  })

  test("a live holder is never cleared, not even with --steal-stale", async (t) => {
    const fx = fixture(t)
    holdByHand(fx, `alive pid=${process.pid} worktree=x started=y`, 600)
    const result = await start(fx, ["--steal-stale", "--timeout", "500ms", ...job(fx, "never", 0)]).done
    assert.equal(result.code, 75)
    assert.equal(existsSync(path.join(fx.lock, "owner")), true)
  })

  test("a dead holder whose process number now belongs to a newer process is cleared", async (t) => {
    const fx = fixture(t)
    holdByHand(fx, `gone pid=${process.pid} worktree=x started=y`)
    const before = new Date(Date.now() - 2 * 3_600_000) // written before this test process started
    utimesSync(path.join(fx.lock, "owner"), before, before)
    const result = await start(fx, ["--timeout", "20s", ...job(fx, "next", 0)]).done
    assert.equal(result.code, 0, result.output)
    assert.deepEqual(log(fx), ["next start", "next end"])
  })

  test("the children of a process that reused the command's number do not keep the lock", async (t) => {
    const fx = fixture(t)
    holdByHand(fx, `gone pid=${deadPid()} worktree=x started=y`)
    const child = path.join(fx.lock, "child")
    writeFileSync(child, String(process.pid)) // this process has children: the run below is one
    const before = new Date(Date.now() - 2 * 3_600_000)
    utimesSync(child, before, before)
    const result = await start(fx, ["--timeout", "20s", ...job(fx, "next", 0)]).done
    assert.equal(result.code, 0, result.output)
  })

  test("a PID in the label is not taken for the holder's", async (t) => {
    const fx = fixture(t)
    const held = heldJob(fx, "first")
    const first = start(fx, ["--label", `x pid=${deadPid()}`, ...held.args])
    await until(() => log(fx).includes("first start"), "the first run")
    rmSync(path.join(fx.lock, "child"))
    assert.equal((await start(fx, ["--timeout", "500ms", ...job(fx, "never", 0)]).done).code, 75)
    held.finish()
    assert.equal((await first.done).code, 0)
  })

  test("a dead holder whose reset still runs is not cleared", async (t) => {
    const fx = fixture(t)
    holdByHand(fx, `gone pid=${deadPid()} worktree=x started=y`)
    writeFileSync(path.join(fx.lock, "child"), String(process.pid))
    assert.equal((await start(fx, ["--timeout", "500ms", ...job(fx, "never", 0)]).done).code, 75)
    assert.equal(existsSync(fx.lock), true)
  })

  test("a lock with no PID needs --steal-stale and an hour of age", async (t) => {
    const fx = fixture(t)
    holdByHand(fx, "#2 by-hand", 10)
    assert.equal((await start(fx, ["--steal-stale", "--timeout", "300ms", ...job(fx, "young", 0)]).done).code, 75)
    const old = new Date(Date.now() - 2 * 3_600_000)
    utimesSync(fx.lock, old, old)
    assert.equal((await start(fx, ["--timeout", "300ms", ...job(fx, "noflag", 0)]).done).code, 75)
    assert.equal((await start(fx, ["--steal-stale", ...job(fx, "old", 0)]).done).code, 0)
    assert.deepEqual(log(fx), ["old start", "old end"])
  })

  test("a wrapper inside a wrapper uses the lock it already has", async (t) => {
    const fx = fixture(t)
    const inner = `node "${SCRIPT}" --timeout 1s ${job(fx, "inner", 0).map((arg) => (arg.includes(" ") ? `"${arg}"` : arg)).join(" ")}`
    const result = await start(fx, ["--", inner]).done
    assert.equal(result.code, 0, result.output)
    assert.deepEqual(log(fx), ["inner start", "inner end"])
    assert.equal(existsSync(fx.lock), false)
  })

  test("a signal stops the command, releases the lock and reports the interruption", async (t) => {
    const fx = fixture(t)
    for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143]]) {
      assert.equal(await interrupt(fx, signal, []), code)
      assert.equal(existsSync(fx.lock), false)
      assert.equal(log(fx).includes(`${signal} end`), false)
    }
  })

  test("an interrupted run still puts main's schema back", async (t) => {
    const fx = fixture(t)
    await withApi(fx, t)
    addMigration(fx)
    assert.equal(await interrupt(fx, "SIGTERM", ["--reset"], fx.branch), 143)
    assert.deepEqual(log(fx), ["reset", "SIGTERM start", "restore-main"])
    assert.equal(existsSync(fx.lock), false)
  })

  test("a worker that finishes its work after SIGTERM still holds the lock", { skip: windows && "taskkill ends the whole tree at once" }, async (t) => {
    const fx = fixture(t)
    const worker = path.join(fx.base, "worker.mjs")
    writeFileSync(worker, `import { appendFileSync, existsSync } from "node:fs"
const events = ${JSON.stringify(fx.events)}
process.on("SIGTERM", () => setTimeout(() => {
  appendFileSync(events, existsSync(${JSON.stringify(fx.lock)}) ? "worker end, locked\\n" : "worker end, unlocked\\n")
  process.exit(0)
}, 1000))
appendFileSync(events, "worker start\\n")
setTimeout(() => process.exit(9), 60_000)`)
    const run = start(fx, ["--", `node "${worker}" & wait`])
    await until(() => log(fx).includes("worker start"), "the worker")
    run.child.kill("SIGTERM")
    assert.equal((await run.done).code, 143)
    assert.deepEqual(log(fx), ["worker start", "worker end, locked"])
    assert.equal(existsSync(fx.lock), false)
  })

  test("a killed wrapper leaves a lock the next run can clear once its command has ended", async (t) => {
    const fx = fixture(t)
    const held = heldJob(fx, "orphan")
    const first = start(fx, held.args)
    await until(() => log(fx).includes("orphan start"), "the command")
    const killed = new Promise((resolve) => first.child.on("exit", resolve)) // "close" would wait for the orphan
    first.child.kill("SIGKILL")
    await killed
    assert.equal(existsSync(fx.lock), true)
    const early = await start(fx, ["--timeout", "2s", ...job(fx, "early", 0)]).done
    assert.equal(early.code, 75, "the orphaned command still runs, so its lock stays")
    held.finish()
    const result = await start(fx, job(fx, "next", 0)).done
    assert.equal(result.code, 0, result.output)
    assert.match(result.output, /half built/)
    assert.deepEqual(log(fx), ["orphan start", "orphan end", "next start", "next end"])
  })

  test("the database check names each fault and its fix, and the command does not run", async (t) => {
    const fx = fixture(t)
    writeFileSync(fx.dockerState, "supabase_db_fake|running|Up (healthy)\nsupabase_kong_fake|exited|Exited (127)\n")
    const kong = await start(fx, ["--db", ...job(fx, "never", 0)], { cwd: fx.branch }).done
    assert.equal(kong.code, 69)
    assert.match(kong.output, /npx supabase stop\n\s+npm run db:start/)
    assert.ok(kong.output.includes(`cd "${fx.repo}"`), "the fix runs in the main checkout")
    writeFileSync(fx.dockerState, "supabase_db_fake|exited|Exited (0)\n")
    const stopped = await start(fx, ["--restore-main", ...job(fx, "never", 0)]).done
    assert.equal(stopped.code, 69)
    assert.match(stopped.output, /is stopped/)
    rmSync(fx.dockerState)
    assert.match((await start(fx, ["--db", ...job(fx, "never", 0)]).done).output, /Start Docker Desktop/)
    assert.deepEqual(log(fx), [])
    assert.equal(existsSync(fx.lock), false)
  })

  test("a project_id a shell would act on is refused before any command runs", async (t) => {
    const fx = fixture(t)
    const mark = path.join(fx.base, "ran")
    writeFileSync(path.join(fx.repo, "supabase", "config.toml"), `project_id = "x$(touch '${mark}')&echo>ran"\n[api]\nport = 1\n`)
    const result = await start(fx, ["--db", ...job(fx, "never", 0)]).done
    assert.equal(result.code, 69)
    assert.match(result.output, /no usable project_id/)
    assert.deepEqual([existsSync(mark), existsSync(path.join(fx.repo, "ran")), log(fx)], [false, false, []])
    assert.equal(existsSync(fx.lock), false)
  })

  test("--reset retries the known container error once, then runs the command", async (t) => {
    const fx = fixture(t)
    await withApi(fx, t)
    failNext(fx, "reset", 1, FLAKE)
    const result = await start(fx, ["--reset", ...job(fx, "tests", 0)]).done
    assert.equal(result.code, 0, result.output)
    assert.deepEqual(log(fx), ["reset", "reset", "tests start", "tests end"])
  })

  test("--reset gives up after the second container error", async (t) => {
    const fx = fixture(t)
    await withApi(fx, t)
    failNext(fx, "reset", 9, FLAKE)
    assert.equal((await start(fx, ["--reset", ...job(fx, "never", 0)]).done).code, 1)
    assert.deepEqual(log(fx), ["reset", "reset"])
    assert.equal(existsSync(fx.lock), false)
  })

  test("--reset does not retry another error, or while Postgres is unhealthy", async (t) => {
    const fx = fixture(t)
    await withApi(fx, t)
    failNext(fx, "reset", 1, "ERROR: syntax error at or near selec (SQLSTATE 42601)")
    assert.equal((await start(fx, ["--reset", ...job(fx, "never", 0)]).done).code, 1)
    assert.deepEqual(log(fx), ["reset"])
    failNext(fx, "reset", 1, FLAKE, "supabase_db_fake|running|Up (unhealthy)")
    const unhealthy = await start(fx, ["--reset", ...job(fx, "never", 0)], { env: { WITH_DB_LOCK_RECOVERY_MS: "500" } }).done
    assert.equal(unhealthy.code, 1)
    assert.match(unhealthy.output, /did not become healthy/)
    assert.deepEqual(log(fx), ["reset", "reset"])
  })

  test("--reset waits for Postgres to recover, however short --poll is", async (t) => {
    const fx = fixture(t)
    await withApi(fx, t)
    const healthy = readFileSync(fx.dockerState, "utf8")
    failNext(fx, "reset", 1, FLAKE, "supabase_db_fake|running|Up (unhealthy)")
    const run = start(fx, ["--poll", "10ms", "--reset", ...job(fx, "tests", 0)])
    await until(() => run.output().includes("DbSetupError"), "the failed reset")
    await wait(1500) // longer than six short polls
    writeFileSync(fx.dockerState, healthy)
    assert.equal((await run.done).code, 0, run.output())
    assert.deepEqual(log(fx), ["reset", "reset", "tests start", "tests end"])
  })

  test("a failed restore is reported, and does not hide the command's own failure", async (t) => {
    const fx = fixture(t)
    await withApi(fx, t)
    addMigration(fx)
    for (const [commandCode, expected] of [[0, 70], [3, 3]]) {
      failNext(fx, "restore-main", 1, "ERROR: broken")
      const result = await start(fx, ["--reset", ...job(fx, "tests", 0, commandCode)], { cwd: fx.branch }).done
      assert.equal(result.code, expected)
      assert.match(result.output, /MAIN'S SCHEMA WAS NOT RESTORED/)
      assert.equal(existsSync(fx.lock), false)
    }
  })

  test("after a reset with a new migration, main's schema goes back before the lock is free", async (t) => {
    const fx = fixture(t)
    await withApi(fx, t)
    addMigration(fx)
    const first = start(fx, ["--reset", ...job(fx, "tests", 0, 3)], { cwd: fx.branch })
    await until(() => log(fx).includes("reset"), "the reset")
    const second = start(fx, job(fx, "next", 0))
    assert.equal((await first.done).code, 3, "a failing command still restores and keeps its exit code")
    assert.equal((await second.done).code, 0)
    assert.deepEqual(log(fx), ["reset", "tests start", "tests end", "restore-main", "next start", "next end"])
  })

  test("a reset by a nested run is undone by the run that holds the lock", async (t) => {
    const fx = fixture(t)
    await withApi(fx, t)
    addMigration(fx)
    const { code, output } = await start(fx, ["--", `node "${SCRIPT}" --reset`], { cwd: fx.branch }).done
    assert.equal(code, 0, output)
    assert.deepEqual(log(fx), ["reset", "restore-main"])
    assert.equal(existsSync(fx.lock), false)
  })

  test("without a reset, or with --no-restore-main, main's schema is not touched", async (t) => {
    const fx = fixture(t)
    await withApi(fx, t)
    addMigration(fx)
    await start(fx, job(fx, "plain", 0), { cwd: fx.branch }).done
    const kept = await start(fx, ["--reset", "--no-restore-main"], { cwd: fx.branch }).done
    assert.match(kept.output, /keeps this branch's schema/)
    assert.deepEqual(log(fx), ["plain start", "plain end", "reset"])
    await start(fx, ["--restore-main"], { cwd: fx.branch }).done
    assert.equal(log(fx).at(-1), "restore-main")
  })
})
