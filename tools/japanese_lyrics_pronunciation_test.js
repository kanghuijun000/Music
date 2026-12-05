"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync("app.js", "utf8");
const start = source.indexOf("function katakanaToHiragana(");
const end = source.indexOf("function attachJapanesePronunciation(", start);
assert.ok(start >= 0 && end > start, "Japanese reading conversion functions must exist");

const context = { hasJapaneseKana: value => /[ぁ-ゖァ-ヺーｦ-ﾟ]/u.test(String(value || "").normalize("NFKC")) };
vm.createContext(context);
vm.runInContext(source.slice(start, end), context);

assert.equal(context.katakanaToHiragana("ヒロイン"), "ひろいん");
assert.equal(context.japaneseKanaToHangul("ひろいん"), "히로인");
assert.equal(context.japaneseKanaToHangul("さくら"), "사쿠라");
assert.equal(context.hasJapaneseKana("ヒロイン"), true);
assert.equal(context.hasJapaneseKana("Hiroin"), false);

const tokenizer = {
  tokenize() {
    return [
      { surface_form: "君", reading: "キミ", pos: "名詞" },
      { surface_form: "と", reading: "ト", pos: "助詞" },
      { surface_form: "歩く", reading: "*", pos: "動詞" },
      { surface_form: "よ", reading: "ヨ", pos: "助詞" }
    ];
  }
};
assert.equal(context.convertJapaneseLyricLine(tokenizer, "君と歩くよ"), "키미토歩く요",
  "unknown kanji must remain visible without discarding converted neighboring tokens");

const kanaTokenizer = {
  tokenize() {
    return [
      { surface_form: "夜", reading: "ヨル", pos: "名詞" },
      { surface_form: "に", reading: "ニ", pos: "助詞" },
      { surface_form: "駆ける", reading: "カケル", pos: "動詞" }
    ];
  }
};
assert.equal(context.convertJapaneseLyricLine(kanaTokenizer, "夜に駆ける"), "요루니카케루",
  "dictionary readings should be converted to Korean phonetic Hangul");

console.log("PASS: Japanese kana conversion, Hangul pronunciation, and safe unknown-kanji fallback.");
