"use client"

import { useEffect, useState, useSyncExternalStore } from "react"

import { Bento, Card, CodeBlock, CodeChip, ListRow, Note, TabSwitch } from "@/components/kit"
import { DESIGN_HOST, DESIGN_ORIGIN } from "@/lib/site-hosts"

import "../_kit/kit-page.css"
import { designKeyForThisBrowser } from "../actions"

// The cards of Connect an AI. The addresses are design.'s own on the live
// site and this server's elsewhere. The page shows the password as dots; the
// copy buttons put the real one in what they copy, fetched once the page is
// live and only for a browser that already gave it.

const DOTS = "••••••••"
const noSubscribe = () => () => {}

/**
 * Where llms.txt and the MCP server answer: design.'s own short addresses on
 * the live site; this server's /design-api/ ones on localhost and Previews,
 * which have no such short addresses.
 */
function useAddresses() {
  const origin = useSyncExternalStore(
    noSubscribe,
    () => (window.location.hostname === DESIGN_HOST ? DESIGN_ORIGIN : window.location.origin),
    () => DESIGN_ORIGIN,
  )
  return origin === DESIGN_ORIGIN
    ? { llms: `${DESIGN_ORIGIN}/llms.txt`, mcp: `${DESIGN_ORIGIN}/mcp` }
    : { llms: `${origin}/design-api/llms`, mcp: `${origin}/design-api/mcp` }
}

/** The password inside single quotes for a shell, whatever characters it holds. */
const shellQuoted = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`
/** The password inside a TOML basic string. */
const tomlEscaped = (text: string) => text.replaceAll("\\", "\\\\").replaceAll('"', '\\"')

/** Each agent's setup with this password: the real one to copy, or dots to show. */
function setups(mcp: string, secret: string) {
  return {
    claude: `claude mcp add --transport http alrahmah-design \\\n  ${mcp} \\\n  --header ${shellQuoted(`Authorization: Bearer ${secret}`)}`,
    codex: `[mcp_servers.alrahmah-design]\nurl = "${mcp}"\nhttp_headers = { Authorization = "Bearer ${tomlEscaped(secret)}" }`,
    // Antigravity names the address serverUrl, and reads this file for its app and its command line alike.
    antigravity: JSON.stringify({ mcpServers: { "alrahmah-design": { serverUrl: mcp, headers: { Authorization: `Bearer ${secret}` } } } }, null, 2),
    other: JSON.stringify({ "alrahmah-design": { url: mcp, headers: { Authorization: `Bearer ${secret}` } } }, null, 2),
  }
}

// What an AI opens, a small page at a time: the MCP server's one tool, kit,
// takes these as its path; the link takes them as &path= (lib/design-site/docs.ts).
const TOOLS = [
  { name: "(no path)", what: "the start page", detail: "The rules for every screen, and the four lists below. An AI opens this first.", icon: "house" },
  { name: "parts", what: "every part’s name", detail: "By group. Then parts/buttons for one part: its import, its example, its code only, its rules.", icon: "filter" },
  { name: "rules", what: "the design rules", detail: "By section. Then rules/components/buttons for one section.", icon: "audit" },
  { name: "tokens", what: "colours, shadows, times", detail: "The token names. Then tokens/values for their values.", icon: "tag" },
  { name: "icons", what: "icon names", detail: "Then icons/search for one icon’s SVG.", icon: "pen" },
  { name: "find", what: "search", detail: "One or two words, such as date. The matching parts, rules, icons and tokens.", icon: "search" },
] as const

// A code block shows the real setup and selects it when the clipboard is refused; a code chip cannot.
const COPY_BLOCK = { copiedMessage: "Copied", copyFailedMessage: "Couldn’t copy. The text is selected: press Ctrl+C." }
const COPY_CHIP = { copiedMessage: "Copied", copyFailedMessage: "Couldn’t copy. Press the copy button again." }

export function ConnectCards() {
  const { llms, mcp } = useAddresses()
  const [key, setKey] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    designKeyForThisBrowser().then(
      (found) => live && setKey(found),
      () => {},
    )
    return () => {
      live = false
    }
  }, [])

  // Until the password arrives, the page shows dots and holds no copy buttons.
  const shown = setups(mcp, DOTS)
  const real = key ? setups(mcp, key) : null

  return (
    <Bento columns={2}>
      <Card stack id="link" title="Any AI that can open a link" caption="ChatGPT, Claude, Gemini: paste this link into the chat.">
        <div className="kp-rowx">
          <CodeChip
            code={`${llms.replace(/^https?:\/\//, "")}?key=${DOTS}`}
            prefix="The link"
            copyValue={key ? `${llms}?key=${encodeURIComponent(key)}` : null}
            copyLabel="Copy link"
            {...COPY_CHIP}
          />
        </div>
        <Note icon="info">The link holds the password. Anyone you send it to can read the design system.</Note>
      </Card>

      <Card stack id="mcp" title="Agents that use MCP" caption="Claude Code, Codex, Antigravity, Cursor and other coding agents.">
        <div className="kp-rowx">
          <CodeChip code={mcp} prefix="The MCP address" copyValue={mcp} copyLabel="Copy address" {...COPY_CHIP} />
        </div>
        <TabSwitch
          label="Agent"
          tabs={[
            { value: "claude", label: "Claude Code", panel: <CodeBlock copyValue={real?.claude ?? null} copyLabel="Copy command" {...COPY_BLOCK}>{shown.claude}</CodeBlock> },
            { value: "codex", label: "Codex", panel: <CodeBlock label="~/.codex/config.toml" copyValue={real?.codex ?? null} copyLabel="Copy settings" {...COPY_BLOCK}>{shown.codex}</CodeBlock> },
            {
              value: "antigravity",
              label: "Antigravity",
              panel: (
                <CodeBlock label="~/.gemini/config/mcp_config.json" copyValue={real?.antigravity ?? null} copyLabel="Copy settings" {...COPY_BLOCK}>
                  {shown.antigravity}
                </CodeBlock>
              ),
            },
          ]}
        />
        {/* Not a fourth tab: four names do not fit the track on a phone, and a cut name is no name. */}
        <CodeBlock label="Any other agent" copyValue={real?.other ?? null} copyLabel="Copy settings for another agent" {...COPY_BLOCK}>
          {shown.other}
        </CodeBlock>
      </Card>

      <Card stack id="tools" title="What an AI can ask for" caption="Read only. Nothing an AI does here changes the app or touches family records." data-bento="full">
        {TOOLS.map((tool) => (
          <ListRow key={tool.name} icon={tool.icon} title={`${tool.name} · ${tool.what}`} caption={tool.detail} />
        ))}
      </Card>
    </Bento>
  )
}
