import { recommended } from "@effect/tsgo/oxlint-presets";
import { defineConfig } from "oxlint";

export default defineConfig({
  // Keep `--ignore-pattern 'repos/**'` on the lint scripts in package.json too: oxlint discovers
  // nested configs (repos/effect/.oxlintrc.json) before applying this list and fails on its plugins.
  ignorePatterns: ["repos/**", ".agents/skills/**", ".claude/skills/**", "**/routeTree.gen.ts"],
  extends: [recommended],
  plugins: ["eslint", "typescript", "unicorn", "oxc", "import", "promise", "vitest"],
  categories: {
    correctness: "error",
    suspicious: "error",
    perf: "error",
  },
  options: {
    typeAware: true,
  },
  rules: {
    "effecttsgo/unstable-api-usage": "off",
    "import/consistent-type-specifier-style": ["error", "prefer-top-level"],
    "import/extensions": ["error", "ignorePackages"],
    "import/first": "error",
    "import/newline-after-import": ["error"],
    "import/no-anonymous-default-export": "error",
    "import/no-cycle": "error",
    "import/no-duplicates": "error",
    "import/no-mutable-exports": "error",
    "import/no-relative-parent-imports": "error",
    // `_tag` is the discriminator of Effect data types and errors.
    "no-underscore-dangle": ["error", { allow: ["_tag"] }],
    "typescript/consistent-type-imports": ["error"],
    "typescript/consistent-return": "off",
  },
});
