import { Pool } from "pg";

import { makeBetterAuth } from "#/core/auth/auth-service.ts";

// Entry point for the better-auth CLI only (see `scripts/generate-auth-migration.ts`).
// The server builds its own instance in `AuthService.layer`.
export const auth = makeBetterAuth({
  pool: new Pool({ connectionString: process.env["DATABASE_URL"] }),
  baseURL: "http://localhost:3000",
  secret: "better-auth-cli-placeholder-secret-0000",
  trustedOrigins: [],
  sendMail: () => {},
});
