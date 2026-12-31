import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { MSG, MESSAGE_TYPES, validateMessage } from "../src/lib/messages.js";

test("C2: registry has unique types and validates known/unknown messages", () => {
  assert.equal(MESSAGE_TYPES.length, new Set(MESSAGE_TYPES).size, "no duplicate message types");
  assert.equal(validateMessage({ type: MSG.CLIP_OPEN }).ok, true);
  const bad = validateMessage({ type: "vns.unknown.nope" });
  assert.equal(bad.ok, false);
  assert.equal(bad.code, "UNKNOWN_TYPE");
  assert.equal(validateMessage(null).ok, false);
  assert.equal(validateMessage({ type: "" }).ok, false);
});

test("C2: every registered type has a real background handler (no dead registry entries)", async () => {
  const bg = await readFile(new URL("../src/background/index.js", import.meta.url), "utf8");
  const handled = new Set([...bg.matchAll(/case "([^"]+)":/g)].map((m) => m[1]));
  const missing = MESSAGE_TYPES.filter((type) => !handled.has(type));
  assert.deepEqual(missing, [], "every registry entry must be dispatched by the background worker");
});
