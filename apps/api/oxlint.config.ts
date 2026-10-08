import { defineConfig } from "oxlint";

// oxlint-disable-next-line import/no-relative-parent-imports
import base from "../../oxlint.config.ts";

export default defineConfig({
  extends: [base],
  plugins: ["node"],
});
