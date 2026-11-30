import "server-only"

import { DOCS_UNREADABLE, findDocs, noDoc, openDoc } from "./docs"

// The design site's MCP server: Streamable HTTP without sessions or streams.
// Each POST carries one JSON-RPC message (or a batch) and gets JSON back.
// Read only. One tool, `kit`, opens the design docs a page at a time
// (lib/design-site/docs.ts): the start page first, then the paths each page
// names. One small tool keeps an agent's context empty until it designs
// something. The route checks the password before anything here runs
// (app/design-api/mcp/route.ts).

export const SERVER_INFO = { name: "alrahmah-design", title: "Al-Rahmah Complex design kit", version: "2.0.0" }
const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"] as const
const INSTRUCTIONS = "The design kit of the Al-Rahmah Complex apps. Before you design or build a screen, call kit with no arguments. Then open only the pages that you need."

type Tool = {
  name: string
  title: string
  description: string
  inputSchema: { type: "object"; properties: Record<string, { type: "string"; description: string }> }
  run: (args: Record<string, unknown>) => Promise<{ text: string; isError?: boolean }>
}

const text = (value: unknown) => (typeof value === "string" ? value : "")

export const TOOLS: Tool[] = [
  {
    name: "kit",
    title: "Open the design kit",
    description: "The Al-Rahmah design kit, as small pages. Call with no arguments for the start page. Each page names the paths to open next.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "A path that a page named. Example: parts/buttons." },
        find: { type: "string", description: "One or two words to search for. Example: date." },
      },
    },
    run: async (args) => {
      const find = text(args.find).trim()
      if (find) return { text: await findDocs(find) }
      const path = text(args.path)
      const doc = await openDoc(path)
      return doc ? { text: doc.text } : { text: await noDoc(path), isError: true }
    },
  },
]

type JsonRpcId = string | number | null
type Request = { jsonrpc: "2.0"; id?: JsonRpcId; method: string; params?: Record<string, unknown> }
type Response = { jsonrpc: "2.0"; id: JsonRpcId; result?: unknown; error?: { code: number; message: string } }

const failure = (id: JsonRpcId, code: number, message: string): Response => ({ jsonrpc: "2.0", id, error: { code, message } })

function isRequest(value: unknown): value is Request {
  if (!value || typeof value !== "object") return false
  const message = value as Record<string, unknown>
  return message.jsonrpc === "2.0" && typeof message.method === "string"
}

/** One message's answer, or null for a notification (no id) or a response from the client. */
export async function answer(message: unknown): Promise<Response | null> {
  if (!isRequest(message)) {
    // A client's response or a malformed message: a response needs no answer.
    const loose = message as Record<string, unknown> | null
    if (loose && typeof loose === "object" && ("result" in loose || "error" in loose)) return null
    return failure(null, -32600, "Invalid request: send a JSON-RPC 2.0 message.")
  }
  const id = message.id
  if (id === undefined) return null
  const params = message.params ?? {}
  switch (message.method) {
    case "initialize": {
      const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : ""
      const protocolVersion = (PROTOCOL_VERSIONS as readonly string[]).includes(asked) ? asked : PROTOCOL_VERSIONS[0]
      return { jsonrpc: "2.0", id, result: { protocolVersion, capabilities: { tools: { listChanged: false } }, serverInfo: SERVER_INFO, instructions: INSTRUCTIONS } }
    }
    case "ping":
      return { jsonrpc: "2.0", id, result: {} }
    case "tools/list":
      return { jsonrpc: "2.0", id, result: { tools: TOOLS.map(({ name, title, description, inputSchema }) => ({ name, title, description, inputSchema, annotations: { readOnlyHint: true, openWorldHint: false } })) } }
    case "tools/call": {
      const tool = TOOLS.find((t) => t.name === params.name)
      if (!tool) return failure(id, -32602, `No tool is called "${String(params.name)}". The tool: ${TOOLS.map((t) => t.name).join(", ")}.`)
      const args = params.arguments && typeof params.arguments === "object" ? (params.arguments as Record<string, unknown>) : {}
      // A page that cannot be read (a rule file missing from the deployment) is this call's error, in the
      // answer's own shape: the other calls of a batch still answer, and the client gets JSON, not a bare 500.
      const result = await tool.run(args).catch((error: unknown) => {
        console.error("design docs: a page could not be read", error)
        return { text: DOCS_UNREADABLE, isError: true }
      })
      return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: result.text }], isError: Boolean(result.isError) } }
    }
    default:
      return failure(id, -32601, `No method "${message.method}". This server answers initialize, ping, tools/list and tools/call.`)
  }
}

/** The answer to a POST body: one message, or a batch; null when nothing needs an answer. */
export async function answerBody(body: unknown): Promise<Response | Response[] | null> {
  if (Array.isArray(body)) {
    if (body.length === 0) return failure(null, -32600, "Invalid request: an empty batch.")
    const answers = (await Promise.all(body.map(answer))).filter((a): a is Response => a !== null)
    return answers.length ? answers : null
  }
  return answer(body)
}
