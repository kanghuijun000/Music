"use strict";
const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

const source = fs.readFileSync("app.js", "utf8");
const start = source.indexOf("function repeatCurrentSong()");
const end = source.indexOf("\nfunction handlePlaylistEnded()", start);
assert.ok(start >= 0 && end > start, "Repeat-one playback helper must exist.");
const helper = source.slice(start, end) + "\nrepeatCurrentSong;";
function run(enabled, videoId, player) {
  const calls = [];
  const context = {
    repeatOneEnabled: enabled,
    currentVideoId: videoId,
    ytPlayer: player ? {
      seekTo: (...args) => { calls.push(["seekTo", ...args]); },
      playVideo: () => { calls.push(["playVideo"]); }
    } : null,
    console
  };
  return { result: vm.runInNewContext(helper, context)(), calls };
}
let result = run(true, "song-1", true);
assert.equal(result.result, true);
assert.deepEqual(result.calls, [["seekTo", 0, true], ["playVideo"]]);
result = run(false, "song-1", true);
assert.equal(result.result, false);
assert.deepEqual(result.calls, []);
result = run(true, "", true);
assert.equal(result.result, false);
assert.deepEqual(result.calls, []);
result = run(true, "song-1", false);
assert.equal(result.result, false);
assert.deepEqual(result.calls, []);

assert.match(source, /if\(repeatCurrentSong\(\)\)\{el\.playbackState\.textContent="한 곡 반복 중";return;\}/);
assert.match(source, /localStorage\.setItem\(REPEAT_ONE_STORAGE_KEY,repeatOneEnabled\?"1":"0"\)/);
assert.ok(source.includes('el.repeatOneButton?.addEventListener("click",()=>setRepeatOneEnabled(!repeatOneEnabled))'));
assert.match(source, /currentVideoId=video\.id;updateRepeatOneButton\(\);/);
const html = fs.readFileSync("index.html", "utf8");
assert.match(html, /id="repeatOneButton"[^>]*disabled/);
const css = fs.readFileSync("style.css", "utf8");
assert.match(css, /\.control-buttons \.repeat-one-button\.is-active/);
console.log("PASS: repeat-one restarts only the current song, remains off without a current song/player, persists the toggle, and has an accessible home control.");
