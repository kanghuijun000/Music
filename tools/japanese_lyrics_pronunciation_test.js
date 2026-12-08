"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const source=fs.readFileSync("app.js","utf8");
const start=source.indexOf("function katakanaToHiragana(");
const end=source.indexOf("function getLyricRenderWindow(",start);
assert.ok(start>=0&&end>start,"Japanese pronunciation implementation must exist");
const context={hasJapaneseKana:value=>/[ぁ-ゖァ-ヺーｦ-ﾟ]/u.test(String(value||"").normalize("NFKC")),currentLyricsTrack:{title:"ヒロイン",artist:"back number"},currentVideoId:"U7pccqyUIr8",lyricLoadToken:1,
 localStorage:{getItem(){return null},setItem(){}},console,Map,Set,Promise,Array,String,Number,Math,Date,URL};
vm.createContext(context);
vm.runInContext(source.slice(start,end),context);
assert.equal(context.convertJapaneseLyricLine(null,"ヒロイン"),"히로인");
assert.equal(context.convertJapaneseLyricLine(null,"メール"),"메에루");
assert.equal(context.convertJapaneseLyricLine(null,"さくら"),"사쿠라");
assert.equal(context.convertJapaneseLyricLine(null,"夜に駆ける"),null);
const ima={tokenize(){return [
 {surface_form:"ああ",reading:"アア",pos:"感動詞"},
 {surface_form:"今",reading:"コン",pos:"名詞"},
 {surface_form:"隣",reading:"トナリ",pos:"名詞"},
 {surface_form:"で",reading:"デ",pos:"助詞"}
]}};
assert.equal(context.convertJapaneseLyricLine(ima,"ああ今隣で"),"아아이마토나리데");
const combined={tokenize(){return [
 {surface_form:"ああ",reading:"アア",pos:"感動詞"},
 {surface_form:"今隣",reading:"コントナリ",pos:"名詞"},
 {surface_form:"で",reading:"デ",pos:"助詞"}
]}};
assert.equal(context.convertJapaneseLyricLine(combined,"ああ今隣で"),"아아이마토나리데");
const futari={tokenize(){return [
 {surface_form:"二人",reading:"ニニン",pos:"名詞"},
 {surface_form:"だけ",reading:"ダケ",pos:"助詞"}
]}};
assert.equal(context.convertJapaneseLyricLine(futari,"二人だけ"),"후타리다케");
const kimi={tokenize(){return [
 {surface_form:"君",reading:"クン",pos:"名詞"},
 {surface_form:"は",reading:"ハ",pos:"助詞"}
]}};
assert.equal(context.convertJapaneseLyricLine(kimi,"君は"),"키미와");
const splitSokuon={tokenize(){return [
 {surface_form:"ま",reading:"マ",pos:"名詞"},
 {surface_form:"っ",reading:"ッ",pos:"記号"},
 {surface_form:"て",reading:"テ",pos:"助詞"}
]}};
assert.equal(context.convertJapaneseLyricLine(splitSokuon,"まって"),"맛테");
const unresolved={tokenize(){return [
 {surface_form:"君",reading:"キミ",pos:"名詞"},
 {surface_form:"謎語",reading:"*",pos:"名詞"},
 {surface_form:"だ",reading:"ダ",pos:"助動詞"}
]}};
assert.equal(context.convertJapaneseLyricLine(unresolved,"君謎語だ"),null);
console.log("PASS: Japanese kana, contextual kanji, long vowels, particle readings, and conservative unresolved-kanji handling.");
