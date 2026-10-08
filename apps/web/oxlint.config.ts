import { defineConfig } from "oxlint";

// oxlint-disable-next-line import/no-relative-parent-imports
import base from "../../oxlint.config.ts";

export default defineConfig({
  extends: [base],
  plugins: ["react", "jsx-a11y"],
  rules: {
    "import/no-unassigned-import": ["error", { allow: ["**/*.css"] }],
    "react/react-in-jsx-scope": "off",
    "react/jsx-no-constructed-context-values": "off",
    "react/no-object-type-as-default-prop": "off",
    "react/only-export-components": ["warn", { allowConstantExport: true }],
  },
});
