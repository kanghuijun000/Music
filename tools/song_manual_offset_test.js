#!/usr/bin/env node
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync("app.js", "utf8");
const start = source.indexOf("function readSongManualOffsets(){");
const end = source.indexOf("const ALBUM_ART_CACHE_KEY=", start);
assert.ok(start >= 0 && end > start, "manual song offset functions must exist");
const block = source.slice(start, end);
const storage = new Map();
const context = {
  SONG_LYRIC_MANUAL_OFFSETS_KEY: "music_song_lyric_manual_offsets_v1",
  currentVideoId: "test-video",
  getSongManualOffsetIdentity: () => ({
    title: "Test Song", artist: "Test Artist", versionKey: "",
    key: "song:test song|test artist|version:"
  }),
  isDeveloperModeEnabled: () => true,
  localStorage: {
    getItem: key => storage.has(key) ? storage.get(key) : null,
    setItem: (key, value) => storage.set(key, value)
  },
  el: {
    manualLyricOffsetInput: { value: "", disabled: false },
    manualLyricOffsetApplyButton: { disabled: false },
    manualLyricOffsetStatus: { textContent: "" }
  },
  showToast: () => {}
};
vm.createContext(context);
vm.runInContext(block, context);

const key = context.getSongManualOffsetIdentity().key;
const saved = { [key]: 12345.678 };
storage.set(context.SONG_LYRIC_MANUAL_OFFSETS_KEY, JSON.stringify(saved));
assert.equal(context.getSongManualLyricOffsetSeconds("test-video"), 12345.678,
  "large saved manual offsets must not be clamped");
assert.equal(context.getSongManualLyricOffsetSeconds("another-video"), 0,
  "manual song offsets must remain isolated to the current video");

context.el.manualLyricOffsetInput.value = "-12345.678";
context.applySongManualLyricOffset();
const persisted = JSON.parse(storage.get(context.SONG_LYRIC_MANUAL_OFFSETS_KEY));
assert.equal(persisted[key], -12345.678,
  "large negative manual offsets must be accepted and persisted");
assert.equal(context.getSongManualLyricOffsetSeconds("test-video"), -12345.678);

context.el.manualLyricOffsetInput.value = "1e309";
context.applySongManualLyricOffset();
assert.equal(context.getSongManualLyricOffsetSeconds("test-video"), -12345.678,
  "non-finite numeric values must still be rejected");
console.log("Song manual lyric offset range tests passed.");
