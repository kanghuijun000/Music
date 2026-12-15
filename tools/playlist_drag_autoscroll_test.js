"use strict";
const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

const source = fs.readFileSync("app.js", "utf8");
const start = source.indexOf("function getPlaylistDragAutoScrollVelocity(");
const end = source.indexOf("\nfunction installPlaylistDrag(", start);
assert.ok(start >= 0 && end > start, "The playlist auto-scroll velocity helper must exist.");
const getVelocity = vm.runInNewContext(
  source.slice(start, end) + "\ngetPlaylistDragAutoScrollVelocity;"
);

assert.equal(getVelocity(400, 0, 800), 0, "No auto-scroll should occur in the middle of the viewport.");
assert.equal(getVelocity(84, 0, 800), 0, "The edge zone should start smoothly at zero speed.");
assert.ok(getVelocity(42, 0, 800) < 0, "Dragging near the top edge should scroll upward.");
assert.ok(getVelocity(0, 0, 800) < getVelocity(42, 0, 800), "Upward speed should increase smoothly toward the edge.");
assert.ok(getVelocity(758, 0, 800) > 0, "Dragging near the bottom edge should scroll downward.");
assert.ok(getVelocity(800, 0, 800) > getVelocity(758, 0, 800), "Downward speed should increase smoothly toward the edge.");
assert.equal(getVelocity(0, 0, 800), -560, "The maximum upward speed should be capped.");
assert.equal(getVelocity(800, 0, 800), 560, "The maximum downward speed should be capped.");

assert.match(source, /requestAnimationFrame\(runAutoScroll\)/, "Auto-scroll must continue smoothly frame by frame.");
assert.match(source, /cancelAnimationFrame\(autoScrollFrame\)/, "Auto-scroll must stop when dragging ends.");
assert.match(source, /getScrollViewport\s*=\s*\(\)=>/, "The implementation must support the nearest scrollable list container.");
assert.match(source, /document\.scrollingElement\|\|document\.documentElement/, "The page itself must scroll when there is no inner scroll container.");
assert.match(source, /stopAutoScroll\(\);dragging=false/, "Auto-scroll must stop before a drag is finalized.");
assert.match(source, /saveMusicPlaylists\(\);renderPlaylistDetail\(\)/, "The existing playlist reorder persistence path must remain in use.");

const css = fs.readFileSync("style.css", "utf8");
assert.match(css, /html\[data-theme="light"\] \.developer-switch input:checked\+span\s*\{[\s\S]*?background:var\(--accent\)/, "The light-theme enabled admin switch must retain its accent color.");
assert.match(css, /\.settings-close-button\s*\{[^}]*position:absolute;[^}]*top:14px;[^}]*right:18px;/, "Only the settings close button must be pinned to the dialog corner.");
assert.match(css, /\.settings-scroll-content\s*\{[^}]*overflow-y:auto/, "Settings content must scroll independently beneath the pinned close button.");
assert.doesNotMatch(css, /#settingsDialog\s*>\s*\.dialog-close-row/, "A pinned full-width close bar must not be created.");
assert.match(fs.readFileSync("index.html", "utf8"), /id="settingsCloseButton"/, "The independently pinned close button must exist.");

console.log("PASS: playlist drag auto-scroll direction, smooth edge acceleration, speed limits, stop behavior, persistence path, and PR #90 styling.");
