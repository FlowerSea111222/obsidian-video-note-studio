import test from "node:test";
import assert from "node:assert/strict";
import { t, locale, applyI18n } from "../src/lib/i18n.js";

test("i18n: t falls back to the key or a default when the browser API is absent", () => {
  assert.equal(t("readerMode"), "readerMode");
  assert.equal(t("readerMode", "阅读模式"), "阅读模式");
  assert.equal(locale(), "zh-CN");
});

test("i18n: applyI18n is a safe no-op without a DOM document", () => {
  assert.equal(applyI18n(null), 0);
  assert.equal(applyI18n({}), 0);
});

test("i18n: messages catalogs contain the same keys for zh_CN and en", async () => {
  const fs = await import("node:fs");
  const zh = JSON.parse(fs.readFileSync(new URL("../src/_locales/zh_CN/messages.json", import.meta.url), "utf8"));
  const en = JSON.parse(fs.readFileSync(new URL("../src/_locales/en/messages.json", import.meta.url), "utf8"));
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort());
  for (const k of Object.keys(zh)) assert.ok(zh[k].message && en[k].message, "both catalogs define " + k);
});
