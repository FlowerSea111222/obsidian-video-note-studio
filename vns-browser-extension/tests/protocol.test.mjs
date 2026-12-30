import test from "node:test";
import assert from "node:assert/strict";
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
