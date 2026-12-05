// Creates the first administrator account (SRS 2.2.1: an administrator must exist after setup).
// Usage: npm run create-admin -- <email> <password> [displayName]
import bcrypt from "bcryptjs";
import { z } from "zod";
import { pool } from "../db";

const [rawEmail, password, displayName = "Administrator"] = process.argv.slice(2);

if (!rawEmail || !password) {
  console.error("Usage: npm run create-admin -- <email> <password> [displayName]");
  process.exit(1);
}
// Same email rule as staff accounts created by an administrator (routes/staff.ts). The login form only
// accepts a valid email address, so an account with anything else could never log in.
const parsedEmail = z.string().trim().email().max(255).safeParse(rawEmail);
if (!parsedEmail.success) {
  console.error(`Not a valid email address: ${rawEmail}`);
  process.exit(1);
}
const email = parsedEmail.data;
if (password.length < 8) {
  console.error("Password must be at least 8 characters.");
  process.exit(1);
}

async function main() {
  const hash = await bcrypt.hash(password, 12);
  await pool.query(
    "INSERT INTO staff_user (email, password_hash, display_name, role, center_id) VALUES (?, ?, ?, 'Administrator', NULL)",
    [email, hash, displayName],
  );
  console.log(`Administrator created: ${email}`);
}

main()
  .catch((err: Error) => {
    console.error(`Failed: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
