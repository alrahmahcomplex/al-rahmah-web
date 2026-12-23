// Runs a command while holding the lock on the local Supabase that all worktrees
// on a machine share (docs/agents/parallel-work.md). Development only: neither
// the app nor CI uses it.
//
//   node scripts/with-db-lock.mjs [options] -- <command>
//
// The lock is the directory <git-common-dir>/local-supabase.lock, so this works
// alongside a session that takes it by hand with `mkdir`.
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"

const HELP = `Usage: node scripts/with-db-lock.mjs [options] -- <command>

  --reset            run \`npm run db:reset\` in this worktree first, in the same hold
  --restore-main     put main's schema back before releasing the lock
  --no-restore-main  never put it back (default: automatic after a reset, when this
                     worktree's migrations differ from origin/main)
  --db               check Docker and local Supabase first (automatic for DB commands)
  --no-db            skip that check
  --label <text>     ticket or branch to show as the holder (default: current branch)
  --timeout <time>   give up waiting after this long, e.g. 90s, 30m, 2h (default 60m)
  --poll <time>      how often to look while waiting (default 5s)
  --steal-stale      take over a lock that names no PID and is over an hour old
  --status           say who holds the lock, then exit

Exit codes: the command's own code; 64 wrong usage; 69 database not ready;
70 main's schema was not put back; 75 gave up waiting; 130/143 interrupted.`

const NO_PID_STALE_MS = 60 * 60_000
// How long Postgres gets to recover after a failed reset. Only the tests shorten it.
const RECOVERY_MS = Number(process.env.WITH_DB_LOCK_RECOVERY_MS) || 25_000
const LOCK_ENV = "WITH_DB_LOCK_TOKEN"
const DB_COMMAND = /test:integration|tests[/\\]integration|test:e2e|playwright|\bdb:reset\b|\bsupabase\b|--project integration/
const SCHEMA_COMMAND = /\bdb:reset\b|\bdb reset\b|\bmigration up\b|\bdb push\b/
const RESET_FLAKE = /DbSetupError|error running container/i

const say = (text) => console.error(`[db-lock] ${text}`)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
class Stop extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

function duration(text, option) {
  const match = /^(\d+(?:\.\d+)?)(ms|s|m|h)?$/.exec(text ?? "")
  if (!match) throw new Stop(64, `${option} needs a time such as 90s, 30m or 2h, not "${text}".`)
  return Number(match[1]) * { ms: 1, s: 1000, m: 60_000, h: 3_600_000 }[match[2] ?? "s"]
}

function parseArgs(argv) {
  const options = { timeout: 60 * 60_000, poll: 5000, command: [] }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === "--") {
      options.command = argv.slice(i + 1)
      break
    } else if (arg === "--reset") options.reset = true
    else if (arg === "--restore-main") options.restore = true
    else if (arg === "--no-restore-main") options.restore = false
    else if (arg === "--db") options.db = true
    else if (arg === "--no-db") options.db = false
    else if (arg === "--steal-stale") options.stealStale = true
    else if (arg === "--status") options.status = true
    else if (arg === "--help" || arg === "-h") options.help = true
    else if (arg === "--timeout" || arg === "--poll") options[arg.slice(2)] = duration(argv[++i], arg)
    else if (arg === "--label") {
      options.label = argv[++i]
      if (!options.label) throw new Stop(64, "--label needs a text.")
    } else throw new Stop(64, `Unknown option "${arg}". Put -- before the command.\n\n${HELP}`)
  }
  return options
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], windowsHide: true }).trim()

// ---- the lock ----------------------------------------------------------------

function isAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code !== "ESRCH" // EPERM: it runs, but belongs to someone else
  }
}

const ask = (file, args) => spawnSync(file, args, { encoding: "utf8", timeout: 30_000, windowsHide: true })
const powershell = (query) => ask("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", query])

// Windows soon gives a dead process's number to a new one. The process that
// wrote `file` started before the file; one that started later is a stranger.
// Asking takes about a second, so an answer is kept for a minute.
const answers = new Map()
function stillRuns(pid, file) {
  if (!isAlive(pid)) return false
  const written = statSync(file, { throwIfNoEntry: false })?.mtimeMs
  if (!written) return true
  const key = `${pid} ${written}`
  const known = answers.get(key)
  if (known && Date.now() - known.at < 60_000) return known.runs
  const result =
    process.platform === "win32"
      ? powershell(`(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}' -ErrorAction Stop).CreationDate.ToUniversalTime().ToString('o')`)
      : ask("ps", ["-o", "lstart=", "-p", String(pid)])
  const startedAt = Date.parse((result.stdout ?? "").trim())
  const runs = !(startedAt > written + 2000) // no answer counts as running
  answers.set(key, { runs, at: Date.now() })
  return runs
}

// A killed wrapper takes its shell down but not what the shell started: a reset
// can go on alone. On Windows those processes still name the shell as their
// parent; elsewhere they share its process group. If in doubt, say it runs.
function commandStillRuns(shell, file) {
  if (stillRuns(shell, file)) return true
  if (process.platform !== "win32") return isAlive(-shell)
  // If the shell's number now belongs to a newer process, that one's children do not count.
  const result = powershell(
    `$new = Get-CimInstance Win32_Process -Filter 'ProcessId=${shell}' -ErrorAction Stop; ` +
      `@(Get-CimInstance Win32_Process -Filter 'ParentProcessId=${shell}' -ErrorAction Stop | Where-Object { -not $new -or $_.CreationDate -lt $new.CreationDate }).Count`,
  )
  return result.status !== 0 || result.stdout.trim() !== "0"
}

const readIfThere = (file) => {
  try {
    return readFileSync(file, "utf8").trim()
  } catch {
    return ""
  }
}

// `dead` is true only when the lock names a PID and neither it nor its command runs.
function readHolder(lock) {
  let since
  try {
    since = statSync(lock).mtimeMs
  } catch {
    return null
  }
  const ownerFile = path.join(lock, "owner")
  const childFile = path.join(lock, "child")
  const owner = readIfThere(ownerFile)
  const pid = Number(/(?:^|\s)pid=(\d+)/.exec(owner)?.[1]) || null
  const child = Number(readIfThere(childFile)) || null
  return { owner, pid, dead: pid !== null && !stillRuns(pid, ownerFile) && !(child && commandStillRuns(child, childFile)), ageMs: Date.now() - since }
}

const describe = (holder) =>
  `${holder.owner || "(no owner written)"}, held ${Math.round(holder.ageMs / 60_000)} min, ${
    holder.pid === null ? "no PID recorded" : holder.dead ? "that process is dead" : "still running"
  }`

function tryTake(lock, ownerLine) {
  try {
    mkdirSync(lock)
  } catch (error) {
    // Windows answers EPERM or EACCES while the old directory is still being deleted.
    if (["EEXIST", "EPERM", "EACCES"].includes(error.code)) return false
    throw error
  }
  try {
    writeFileSync(path.join(lock, "owner"), `${ownerLine}\n`)
  } catch (error) {
    rmSync(lock, { recursive: true, force: true })
    throw error
  }
  return true
}

// Removes an abandoned lock. The guard directory lets one waiter do this at a
// time, and the owner is read again inside it, so a waiter that looked a moment
// ago cannot delete the lock another waiter has taken since.
function clearStale(lock, seen, mayClear) {
  const guard = `${lock}.clearing`
  try {
    mkdirSync(guard)
  } catch {
    if (existsSync(guard) && Date.now() - statSync(guard, { throwIfNoEntry: false })?.mtimeMs > 60_000) {
      say(`An earlier takeover was cut short. Check that no other session is waiting, then delete ${guard}`)
    }
    return false
  }
  try {
    const now = readHolder(lock)
    if (!now || now.owner !== seen.owner || !mayClear(now)) return false
    const aside = `${lock}.stale-${process.pid}`
    renameSync(lock, aside)
    rmSync(aside, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    return true
  } catch (error) {
    say(`Could not clear the abandoned lock yet: ${error.message}`)
    return false
  } finally {
    rmSync(guard, { recursive: true, force: true })
  }
}

async function acquire(lock, ownerLine, options, interrupted) {
  const deadline = Date.now() + options.timeout
  const mayClear = (holder) => holder.dead || (options.stealStale && holder.pid === null && holder.ageMs > NO_PID_STALE_MS)
  let lastSeen
  let tookOver = false
  for (;;) {
    if (interrupted()) throw new Stop(interrupted(), "Interrupted while waiting; the other session's lock is untouched.")
    if (tryTake(lock, ownerLine)) return tookOver
    const holder = readHolder(lock)
    if (holder && mayClear(holder)) {
      if (clearStale(lock, holder, mayClear)) {
        say(`Cleared an abandoned lock: ${describe(holder)}`)
        tookOver = true
        continue
      }
    } else if (holder && holder.owner !== lastSeen) {
      lastSeen = holder.owner
      say(`Waiting. Held by ${describe(holder)}`)
      if (holder.pid === null && holder.ageMs > NO_PID_STALE_MS) say("It names no PID, so I can't tell if it is abandoned. If you know it is, use --steal-stale.")
    }
    if (Date.now() >= deadline) throw new Stop(75, `Gave up waiting. ${holder ? `Still held by ${describe(holder)}` : `Could not create ${lock}`}`)
    await sleep(Math.min(options.poll, Math.max(1, deadline - Date.now())))
  }
}

function release(lock, ownerLine) {
  if (readIfThere(path.join(lock, "owner")) !== ownerLine) {
    say("The lock is no longer mine (someone removed or replaced it), so I left it alone.")
    return
  }
  rmSync(lock, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
}

// ---- running things ----------------------------------------------------------

const quote = (arg) => {
  if (/^[\w@%+=:,./\\-]+$/.test(arg)) return arg
  return process.platform === "win32" ? `"${arg.replace(/"/g, '\\"')}"` : `'${arg.replace(/'/g, `'\\''`)}'`
}
// One argument is a whole shell command ("npm run a && npm run b"); several are quoted.
const commandLine = (args) => (args.length === 1 ? args[0] : args.map(quote).join(" "))

function killTree(child) {
  if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true })
  else {
    try {
      process.kill(-child.pid, "SIGTERM")
    } catch {}
  }
}

// On Windows taskkill has already ended the whole tree. Elsewhere a worker may
// catch SIGTERM and outlive its shell, so wait for the group, then force it.
async function groupEnds(pid) {
  if (process.platform === "win32") return
  for (const [signal, ms] of [["SIGTERM", 10_000], ["SIGKILL", 5000]]) {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (!isAlive(-pid)) return
    if (signal === "SIGTERM") {
      say("The command did not stop within 10 seconds, so I am forcing it.")
      try {
        process.kill(-pid, "SIGKILL")
      } catch {}
    }
  }
}

// ---- local Supabase ----------------------------------------------------------

function supabaseConfig(root) {
  const text = readFileSync(path.join(root, "supabase", "config.toml"), "utf8")
  const api = text.split(/^\[/m).find((section) => section.startsWith("api]"))
  const project = /^project_id\s*=\s*"([^"]+)"/m.exec(text)?.[1] ?? ""
  // It goes into a shell command below, so it may hold nothing a shell acts on.
  if (!/^[\w.-]+$/.test(project)) throw new Stop(69, `supabase/config.toml has no usable project_id ("${project}").`)
  return { project, port: Number(/^port\s*=\s*(\d+)/m.exec(api ?? "")?.[1]) }
}

// Through the shell, because `docker` may be a .cmd on Windows.
const docker = (args) => spawnSync(`docker ${args}`, { shell: true, encoding: "utf8", timeout: 20_000, windowsHide: true })

function containers(project) {
  const result = docker(`ps -a --filter "name=_${project}" --format "{{.Names}}|{{.State}}|{{.Status}}"`)
  if (result.status !== 0) return null
  return result.stdout
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [name, state, status] = line.split("|")
      return { name, running: state === "running", healthy: state === "running" && !/unhealthy|starting/.test(status) }
    })
}

function databaseProblem(root, main) {
  const { project, port } = supabaseConfig(root)
  const list = containers(project)
  if (!list) return { problem: "Docker is not answering. Start Docker Desktop, wait until it says it is running, then try again." }
  const find = (service) => list.find((container) => container.name === `supabase_${service}_${project}`)
  const start = `  cd "${main}"\n  npm run db:start`
  if (!list.some((container) => container.running)) return { problem: `Local Supabase is stopped. Start it from the main checkout:\n${start}` }
  if (!find("kong")?.running) {
    return {
      problem:
        "Local Supabase is up but its API container (kong) is not. Restart it from the main checkout, never from a task worktree " +
        `(kong keeps files open from the checkout that started it):\n  cd "${main}"\n  npx supabase stop\n  npm run db:start`,
    }
  }
  if (!find("db")?.healthy) return { problem: `Postgres is not healthy. Look at: docker logs supabase_db_${project}`, wait: true }
  return { port, project }
}

async function checkDatabase(root, main, interrupted) {
  let result
  for (let attempt = 0; attempt < 6; attempt++) {
    if (attempt) await sleep(5000)
    if (interrupted()) throw new Stop(interrupted(), "Interrupted.")
    result = databaseProblem(root, main)
    if (result.problem && !result.wait) break
    if (result.problem) continue
    // Any answer below 500 will do: without a key the API says 401.
    const answered = await fetch(`http://127.0.0.1:${result.port}/auth/v1/health`, { signal: AbortSignal.timeout(5000) }).then(
      (response) => response.status < 500,
      () => false,
    )
    if (answered) {
      warnAboutKongMounts(result.project, main)
      return
    }
    result = { problem: `The local Supabase API at 127.0.0.1:${result.port} does not answer, though its containers run.` }
  }
  throw new Stop(69, result.problem)
}

function warnAboutKongMounts(project, main) {
  const result = docker(`inspect supabase_kong_${project} --format "{{range .Mounts}}{{.Source}}|{{end}}"`)
  const gone = (result.stdout ?? "").trim().split("|").filter((source) => path.isAbsolute(source) && !existsSync(source))
  if (gone.length) {
    say(`Works now, but kong will not start after the next Docker restart: it uses files from a deleted checkout (${gone[0]}).`)
    say(`When nobody holds the lock: cd "${main}", npx supabase stop, npm run db:start`)
  }
}

// Differences in either direction count: a branch behind main lacks main's newest migration.
function migrationsDiffer(root) {
  try {
    const tracked = git("-C", root, "diff", "--name-only", "origin/main", "--", "supabase/migrations")
    const untracked = git("-C", root, "ls-files", "--others", "--exclude-standard", "--", "supabase/migrations")
    return [tracked, untracked].filter(Boolean).join("\n").split("\n").filter(Boolean)
  } catch (error) {
    say(`Could not compare migrations with origin/main (${error.message.split("\n")[0]}); treating them as different.`)
    return ["(unknown)"]
  }
}

// ---- main --------------------------------------------------------------------

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) return console.log(HELP), 0

  const root = path.resolve(git("rev-parse", "--show-toplevel"))
  const common = path.resolve(git("rev-parse", "--path-format=absolute", "--git-common-dir"))
  const mainCheckout = path.dirname(common)
  const lock = path.join(common, "local-supabase.lock")

  if (options.status) {
    const holder = readHolder(lock)
    console.log(holder ? `Held by ${describe(holder)}` : "Free")
    return 0
  }
  if (!options.command.length && !options.reset && !options.restore) throw new Stop(64, `Nothing to run.\n\n${HELP}`)
  const command = commandLine(options.command)

  // A wrapped script that calls this again already has the lock: waiting would never end.
  const inherited = process.env[LOCK_ENV]
  const nested = Boolean(inherited) && readIfThere(path.join(lock, "owner")).includes(`token=${inherited}`)
  const token = nested ? inherited : randomUUID().slice(0, 8)
  const label = options.label ?? (git("branch", "--show-current") || "detached")
  // The PID is read back from this line, so the label may not hold one.
  const ownerLine = `${label.replace(/\s+/g, " ").replace(/pid=/g, "pid ")} pid=${process.pid} worktree=${root} started=${new Date().toISOString()} token=${token}`

  let current = null
  let signalCode = 0
  let signals = 0
  const interrupted = () => signalCode
  for (const [signal, code] of Object.entries({ SIGINT: 130, SIGBREAK: 130, SIGHUP: 129, SIGTERM: 143 })) {
    if (signal === "SIGBREAK" && process.platform !== "win32") continue
    process.on(signal, () => {
      signals++
      signalCode ||= code
      if (current) killTree(current)
    })
  }

  // `capture` keeps the output as well as showing it, to recognise the reset flake.
  const run = (line, cwd, capture = false) =>
    new Promise((resolve, reject) => {
      const child = spawn(line, {
        cwd,
        shell: true,
        detached: process.platform !== "win32",
        stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
        env: { ...process.env, [LOCK_ENV]: token },
      })
      current = child
      let output = ""
      if (capture) {
        child.stdout.on("data", (data) => (process.stdout.write(data), (output += data)))
        child.stderr.on("data", (data) => (process.stderr.write(data), (output += data)))
      }
      if (!nested && child.pid) writeFileSync(path.join(lock, "child"), String(child.pid))
      child.on("error", (error) => ((current = null), reject(error)))
      const signalsBefore = signals
      child.on("close", async (code) => {
        if (signals > signalsBefore) await groupEnds(child.pid)
        current = null
        resolve({ code: code ?? 1, output })
      })
    })

  const resetDatabase = async (line, cwd) => {
    const allowedSignals = signals
    const first = await run(line, cwd, true)
    if (first.code === 0 || signals > allowedSignals || !RESET_FLAKE.test(first.output)) return first.code
    const { project } = supabaseConfig(root)
    for (let attempt = 0; attempt < 6; attempt++) {
      if (attempt) await sleep(RECOVERY_MS / 5)
      if (signals > allowedSignals) return first.code
      if (containers(project)?.find((container) => container.name === `supabase_db_${project}`)?.healthy) {
        say("The reset hit the known Windows container error and Postgres is healthy. Trying once more in the same hold.")
        return (await run(line, cwd, true)).code
      }
    }
    say("The reset failed and Postgres did not become healthy, so I did not retry.")
    return first.code
  }

  let acquired = false
  // Last resort for a crash; the normal path below has already released by then.
  process.on("exit", () => acquired && release(lock, ownerLine))

  if (!nested) {
    const tookOver = await acquire(lock, ownerLine, options, interrupted)
    acquired = true
    say(`Taken by ${label}.`)
    if (tookOver && !options.reset) say("The last holder died part way, so the database may be half built. Add --reset if your command uses it.")
  }

  let code = 0
  // The worktrees that changed the schema in this hold. Kept in the lock, so the
  // run that holds it also knows about a reset by a run nested inside it.
  const touchedFile = path.join(lock, "schema-changed-by")
  const touched = () => [...new Set(readIfThere(touchedFile).split("\n").filter(Boolean))]
  const noteSchemaChange = () => {
    if (!(nested && options.restore === false)) appendFileSync(touchedFile, `${root}\n`)
  }
  const usesDatabase = options.db ?? Boolean(options.reset || options.restore || DB_COMMAND.test(command))
  let databaseReady = !usesDatabase
  try {
    if (usesDatabase) await checkDatabase(root, mainCheckout, interrupted)
    databaseReady = true
    if (options.reset && !interrupted()) {
      noteSchemaChange()
      code = await resetDatabase("npm run db:reset", root)
      if (code) say(`The reset failed (exit ${code}), so the command did not run.`)
    }
    if (!code && command && !interrupted()) {
      if (SCHEMA_COMMAND.test(command)) noteSchemaChange()
      code = (await run(command, process.cwd())).code
    }
    code = interrupted() || code
  } finally {
    try {
      // A nested run leaves this to the run that holds the lock, unless told to do it.
      const restored = (nested && !options.restore) || (await restoreMain())
      if (!restored) code ||= 70
    } finally {
      if (acquired) {
        release(lock, ownerLine)
        acquired = false
        say("Released.")
      }
    }
  }
  return code

  async function restoreMain() {
    if (!databaseReady) return true // the check failed, so nothing ran and nothing changed
    const different = [...new Set((options.restore ? [root, ...touched()] : touched()).flatMap(migrationsDiffer))]
    if (options.restore === false) {
      if (different.length) say("The database keeps this branch's schema (--no-restore-main). Tell the next session.")
      return true
    }
    if (!options.restore && !different.length) return true
    if (migrationsDiffer(mainCheckout).length) say(`${mainCheckout} is not at origin/main's migrations. Restoring what it has; run git pull --ff-only there.`)
    say(`Putting main's schema back${different.length ? ` (this worktree differs in: ${different.slice(0, 3).join(", ")}${different.length > 3 ? ", …" : ""})` : ""}.`)
    // From this worktree: its CLI is installed, and --no stops npx fetching another version.
    const line = `npx --no supabase db reset --workdir ${quote(mainCheckout)}`
    const result = await resetDatabase(line, root)
    if (result) say(`MAIN'S SCHEMA WAS NOT RESTORED (exit ${result}). Run this under the lock before anyone tests:\n  ${line}`)
    return result === 0
  }
}

main().then(
  (code) => process.exit(code),
  (error) => {
    say(error instanceof Stop ? error.message : (error.stack ?? String(error)))
    process.exit(error instanceof Stop ? error.code : 1)
  },
)
