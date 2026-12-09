import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Every screen is built from the kit (#316, #332, #508): no file under
// app/staff/ may import the old parts, and only the kit's toast imports sonner.
const OLD_PARTS = "is an old part: a staff screen uses components/kit and components/icons only (components/kit/README.md).";
const UI_FOLDER = { regex: "(^@/|/)components/ui(/|$)", message: "components/ui is gone: every part comes from components/kit (AGENTS.md)." };
const SONNER = { name: "sonner", message: "Use toast and Toaster from components/kit: only components/kit/toast.tsx imports sonner." };

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["**/*.{ts,tsx,mjs}"],
    ignores: ["app/staff/**", "components/kit/toast.tsx"],
    rules: {
      "no-restricted-imports": ["error", { paths: [SONNER], patterns: [UI_FOLDER] }],
    },
  },
  {
    files: ["app/staff/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [SONNER],
          patterns: [
            UI_FOLDER,
            {
              regex: "(^@/|/)components/staff(/|$)",
              message: `components/staff ${OLD_PARTS}`,
            },
            {
              regex: "(^|/)_shell(/|$)",
              message: `The old shell ${OLD_PARTS}`,
            },
            {
              regex: "(^@/|/)components/status-chip$",
              message: `The old StatusChip ${OLD_PARTS}`,
            },
          ],
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Agent folders. Worktrees under .claude/ and .worktrees/ are full
    // checkouts, each with its own .next build output.
    ".claude/**",
    ".codex/**",
    ".worktrees/**",
  ]),
]);
