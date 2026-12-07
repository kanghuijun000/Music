"use strict";
const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

const source = fs.readFileSync("app.js", "utf8");
assert.match(source, /function shufflePlaylist\(id\)\{[\s\S]*?findPlaylist\(id\)/);
const end = source.indexOf("\nfunction shufflePlaylist(id)", start);
assert.ok(start >= 0 && end > start, "The playlist shuffle helper must exist as an isolated function.");
const shufflePlaylistSongs = vm.runInNewContext(
  source.slice(start, end) + "\nshufflePlaylistSongs;"
);

const songs = [
  { id: "a", title: "A" },
  { id: "b", title: "B" },
  { id: "c", title: "C" },
];
const original = songs.slice();
const shuffled = shufflePlaylistSongs(songs, () => 0);
assert.deepEqual(Array.from(shuffled, song => song.id), ["b", "c", "a"]);
assert.deepEqual(songs, original, "Shuffling must not mutate the original array.");
assert.ok(shuffled.every(song => songs.includes(song)), "Every original song object must be retained.");

const unchangedRandom = shufflePlaylistSongs(songs, () => 0.999999);
assert.deepEqual(
  Array.from(unchangedRandom, song => song.id),
  ["c", "b", "a"],
  "A shuffle must still change the order when random values initially produce the original order."
);
assert.deepEqual(Array.from(shufflePlaylistSongs([songs[0]], () => 0), song => song.id), ["a"]);
assert.deepEqual(Array.from(shufflePlaylistSongs([], () => 0)), []);

assert.match(source, /const currentSongId=activePlaylistId===id\?item\.songs\[activePlaylistIndex\]\?\.id:""/);
assert.match(source, /if\(currentSongId\)activePlaylistIndex=item\.songs\.findIndex\(song=>song\.id===currentSongId\)/);
assert.match(source, /if\(!saveMusicPlaylists\(\)\)\{\s*item\.songs=previousSongs;/);
assert.ok(source.includes('getElementById("playlistShuffleButton").addEventListener("click",()=>shufflePlaylist(openedPlaylistId))'));
assert.match(source, /function shufflePlaylist\\(id\\)\\{[\\s\\S]*?findPlaylist\\(id\\)/);

const html = fs.readFileSync("index.html", "utf8");
assert.match(html, /id="playlistShuffleButton"[^>]*disabled/);
const css = fs.readFileSync("style.css", "utf8");
assert.match(css, /\.playlist-shuffle-button:disabled/);

console.log("PASS: playlist shuffle randomizes one playlist, preserves songs and current playback, persists safely, and exposes a disabled-safe UI control.");
