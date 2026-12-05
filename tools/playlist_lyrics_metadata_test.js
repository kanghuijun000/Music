"use strict";
const fs = require("node:fs");
const assert = require("node:assert/strict");

const source = fs.readFileSync("app.js", "utf8");

assert.match(source, /description:String\(v\.snippet\.description\|\|""\)/,
  "Playlist search results must retain the YouTube description.");
assert.match(source, /item\.songs\.push\(\{id:song\.id,title:song\.title,channelTitle:song\.channelTitle,description:String\(song\.description\|\|""\)/,
  "Saving a playlist song must persist its description.");
assert.match(source, /restorePlaylistSongDescription\(song,activePlaylistId,index\)/,
  "Playlist playback must recover metadata for legacy saved entries.");
assert.match(source, /async function restorePlaylistSongDescription\(song,playlistId,index\)[\s\S]*?youtubeRequest\("videos",\{part:"snippet",id:song\.id\}\)/,
  "Legacy metadata recovery must request the video's snippet.");
assert.match(source, /savedSong\.description=description;[\s\S]*?currentVideoId!==song\.id\|\|activePlaylistId!==playlistId\|\|activePlaylistIndex!==index/,
  "Recovered metadata must be saved and stale playback responses must not replace the current song.");
assert.match(source, /description:String\(v\.snippet\.description\|\|""\),thumbnail:/,
  "Playlist search result objects must include the description before saving.");

console.log("PASS: playlist lyric identity metadata is retained and legacy playlist entries can recover it.");
