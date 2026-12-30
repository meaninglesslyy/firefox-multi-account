"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");

require(path.join(__dirname, "..", "extension", "shared.js"));
const { siteKeyFromUrl, safeHttpUrl, sanitizeName, colorValue, COLORS, ICONS } = globalThis.MAC;

const siteCases = [
  ["https://www.example.com/a/b?q=1#x", "example.com"],
  ["https://mail.google.com/mail/u/0", "google.com"],
  ["https://accounts.google.com/signin", "google.com"],
  ["https://foo.bar.example.com.cn/path", "example.com.cn"],
  ["https://www.example.co.uk", "example.co.uk"],
  ["https://news.bbc.co.uk", "bbc.co.uk"],
  ["http://localhost:3000/app", "localhost"],
  ["http://127.0.0.1:8080", "127.0.0.1"],
  ["https://192.168.1.20/", "192.168.1.20"],
  ["https://example.com./", "example.com"],
  ["https://xn--fiqs8s.example.com/", "example.com"],
  ["about:blank", null],
  ["moz-extension://abc/popup.html", null],
  ["file:///C:/test.html", null],
  ["not a url", null],
  ["", null],
  [null, null],
];

for (const [input, expected] of siteCases) {
  assert.equal(siteKeyFromUrl(input), expected, `siteKey(${JSON.stringify(input)})`);
}

const urlCases = [
  ["https://example.com/a", "https://example.com/a"],
  ["http://localhost:3000/", "http://localhost:3000/"],
  ["javascript:alert(1)", null],
  ["data:text/html,x", null],
  ["about:blank", null],
  ["", null],
];
for (const [input, expected] of urlCases) {
  assert.equal(safeHttpUrl(input), expected, `safeHttpUrl(${JSON.stringify(input)})`);
}

assert.equal(sanitizeName("  工作   号  "), "工作 号");
assert.equal(sanitizeName("a".repeat(40)), "a".repeat(24));
assert.equal(sanitizeName("\u0000\u0007名字"), "名字");
assert.equal(sanitizeName(null), "");

assert.equal(colorValue("blue"), COLORS.blue);
assert.equal(colorValue("not-a-color"), COLORS.purple);
assert.ok(ICONS.includes("fingerprint"));

console.log(`✓ ${siteCases.length + urlCases.length + 7} core assertions passed`);
