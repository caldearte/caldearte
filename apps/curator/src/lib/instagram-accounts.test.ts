import { test } from "node:test";
import assert from "node:assert/strict";
import { INSTAGRAM_ACCOUNTS } from "./instagram-accounts.js";

// laescalagaleria and mamchiloe were each registered twice (2026-08-24/27),
// unnoticed until 2026-12-19.
test("INSTAGRAM_ACCOUNTS: no account is registered twice", () => {
  const usernames = INSTAGRAM_ACCOUNTS.map((a) => a.username.toLowerCase());
  assert.deepEqual(usernames.filter((u, i) => usernames.indexOf(u) !== i), []);
});
