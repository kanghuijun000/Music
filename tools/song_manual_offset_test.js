#!/usr/bin/env node
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync("app.js", "utf8");
const start = source.indexOf("function getSongManualOffsetIdentity(){");
const end = source.indexOf("const ALBUM_ART_CACHE_KEY=", start);
assert.ok(start >= 0 && end > start, "manual video offset functions must exist");
const block = source.slice(start, end);
const storage = new Map();
let currentVideoId = "test-video-a";
let currentVideoMetadata = { id: currentVideoId, title: "Test Song", channelTitle: "Test Artist" };
const context = {
  SONG_LYRIC_MANUAL_OFFSETS_KEY: "music_song_lyric_manual_offsets_v1",
  get currentVideoId() { return currentVideoId; },
  get currentVideoMetadata() { return currentVideoMetadata; },
  currentLyricsTrack: null,
  currentIdentifiedTrack: null,
  getLyricsIdentity: () => ({ title: "Test Song", artist: "Test Artist", versionKey: "" }),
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

const keyA = context.getSongManualOffsetIdentity().key;
assert.equal(keyA, "video:test-video-a",
  "manual correction key must be the exact YouTube video ID");
storage.set(context.SONG_LYRIC_MANUAL_OFFSETS_KEY, JSON.stringify({
  [keyA]: 0.275,
  "song:test song|test artist|version:": 9.5
}));
assert.equal(context.getSongManualLyricOffsetSeconds("test-video-a"), 0.275,
  "the current video's manual offset must be loaded");
assert.equal(context.getSongManualLyricOffsetSeconds("another-video"), 0,
  "a different video must never inherit this video's manual offset");

currentVideoId = "test-video-b";
currentVideoMetadata = { id: currentVideoId, title: "Test Song (Official Audio)", channelTitle: "Test Artist - Topic" };
const keyB = context.getSongManualOffsetIdentity().key;
assert.equal(keyB, "video:test-video-b",
  "same-song alternate uploads must receive a different manual correction key");
assert.notEqual(keyA, keyB);
assert.equal(context.getSongManualLyricOffsetSeconds("test-video-b"), 0,
  "legacy song-wide offsets must not be applied to a video");
context.el.manualLyricOffsetInput.value = "-0.42";
context.applySongManualLyricOffset();
let persisted = JSON.parse(storage.get(context.SONG_LYRIC_MANUAL_OFFSETS_KEY));
assert.equal(persisted[keyB], -0.42,
  "manual correction must be persisted under the current video ID");
assert.equal(context.getSongManualLyricOffsetSeconds("test-video-b"), -0.42);
currentVideoId = "test-video-a";
currentVideoMetadata = { id: currentVideoId, title: "Test Song", channelTitle: "Test Artist" };
assert.equal(context.getSongManualLyricOffsetSeconds("test-video-a"), 0.275,
  "switching back to the first upload must restore its independently saved correction");
currentVideoId = "test-video-b";
currentVideoMetadata = { id: currentVideoId, title: "Test Song (Official Audio)", channelTitle: "Test Artist - Topic" };

context.el.manualLyricOffsetInput.value = "0";
context.applySongManualLyricOffset();
persisted = JSON.parse(storage.get(context.SONG_LYRIC_MANUAL_OFFSETS_KEY));
assert.equal(Object.hasOwn(persisted, keyB), false,
  "zero correction must clear only the current video's entry");
assert.equal(persisted[keyA], 0.275,
  "clearing one video's correction must preserve other video entries");

currentVideoId = "mismatched-current";
currentVideoMetadata = { id: "stale-metadata", title: "Test Song", channelTitle: "Test Artist" };
assert.equal(context.getSongManualOffsetIdentity(), null,
  "stale video metadata must not produce a manual offset identity");
assert.equal(context.getSongManualLyricOffsetSeconds("mismatched-current"), 0,
  "stale video metadata must never apply an offset");

console.log("Per-video manual lyric offset isolation tests passed.");
