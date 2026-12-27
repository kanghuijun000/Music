"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const css = fs.readFileSync("style.css", "utf8");
const updater = fs.readFileSync("native-updater.js", "utf8");
const app = fs.readFileSync("app.js", "utf8");
const html = fs.readFileSync("index.html", "utf8");
assert.match(css, /html:has\(dialog\[open\]\)/, "open dialogs must lock document scrolling");
assert.match(css, /body:has\(dialog\[open\]\)/, "open dialogs must lock body scrolling");
assert.match(css, /overscroll-behavior:none!important/, "background scroll chaining must be disabled");
assert.match(css, /dialog\[open\][\s\S]*?overscroll-behavior:contain/, "dialog content must retain contained scrolling");
assert.match(updater, /dialog\.showModal\(\)/, "update prompt must use the modal top layer");
assert.match(updater, /completionDialog\.showModal\(\)/, "completion notice must use the modal top layer");
assert.match(app, /settingsDialog\.showModal\(\)/, "settings prompt must use the modal top layer");
assert.match(app, /apiGuideDialog\.showModal\(\)/, "settings guide must use the modal top layer");
assert.ok(html.includes('<dialog class="settings-dialog api-guide-dialog" id="apiGuideDialog">'), "API guide dialog must remain present");
assert.ok(!html.includes("api-guide-drag-handle"), "API guide must not contain swipe-to-dismiss handle");
assert.match(html, /<div class="api-guide-scroll-content">[\s\S]*api-guide-steps[\s\S]*<\/div>\s*<\/dialog>/, "API guide instructions must be inside a dedicated scroll container");
assert.match(html, /<button class="icon-button close-button" aria-label="닫기">×<\/button>/, "API guide must retain its explicit X close button");
assert.match(css, /\.api-guide-scroll-content[\s\S]*?overflow-y:auto[\s\S]*?touch-action:pan-y/, "API guide content must support native vertical touch scrolling");
assert.match(css, /\.api-guide-dialog\[open\]\{\s*display:flex/, "API guide must use a flex layout when opened");
assert.match(css, /\.api-guide-dialog>\.dialog-close-row\{flex:0 0 auto/, "API guide close button row must remain fixed above the scroll area");
assert.match(css, /\.api-guide-dialog\[open\][\s\S]*?overflow:hidden/, "API guide dialog must keep the close header fixed while content scrolls");
assert.doesNotMatch(app, /apiGuideDragHandle|finishApiGuideDrag|apiGuideDialog\.style\.transform/, "API guide must not implement swipe-to-dismiss");


assert.match(app, /playlistEl\.searchDialog\.showModal\(\)/, "playlist search dialog must use the modal top layer");
console.log("Modal scroll-lock regression checks passed.");
