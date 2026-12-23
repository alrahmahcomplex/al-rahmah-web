// The start page of the design docs (29 Nov 2026): the rules that apply to
// every screen, in short sentences an AI and a person read the same way. The
// design site's first page, llms.txt and the MCP server show this one list.
// Each rule names the page to open for more: a rule's page (a file under
// design/), the shell's part or the tokens. DESIGN.md, the index, gives the
// same nine in the same words;
// tests/unit/design-site-docs.test.ts fails when a path stops existing or the
// two lists differ.

export const HOME_TITLE = "Al-Rahmah Complex design kit"
export const HOME_LEAD = "Use this kit to build each screen of the Al-Rahmah Complex apps."

export type HomeRule = { text: string; path?: string }

export const HOME_RULES: readonly HomeRule[] = [
  { text: "Use only kit parts. Import each part. Do not draw a part, an icon or the logo again.", path: "rules/components" },
  { text: "If the kit does not have a part, or a part does not fit, ask the owner before you make or change one. With a yes, add or change the part in the kit first. Then use it.", path: "rules/components" },
  { text: "Put each page in the shell.", path: "parts/shell" },
  { text: "Use one orange button on a screen, for the next step. Put white text and white icons on orange.", path: "rules/colors/named-rules" },
  { text: "Use a token for each colour, shadow and time. Do not write a colour value in a screen.", path: "tokens" },
  { text: "Use Exo italic for titles, questions and buttons. Use Geist for all other text.", path: "rules/typography/named-rules" },
  { text: "Lift only the card that holds the task.", path: "rules/elevation-depth/named-rules" },
  { text: "Do not change the look of a kit part in the CSS of a screen.", path: "rules/dos-and-donts/dont" },
  { text: "Add a reduced-motion rule with each animation.", path: "rules/states/motion" },
]
