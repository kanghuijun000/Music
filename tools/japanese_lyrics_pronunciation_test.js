"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync("app.js", "utf8");
const start = source.indexOf("function katakanaToHiragana(");
const end = source.indexOf("function attachJapanesePronunciation(", start);
assert.ok(start >= 0 && end > start, "Japanese reading conversion functions must exist");

const context = {
  hasJapaneseKana: value => /[ぁ-ゖァ-ヺーｦ-ﾟ]/u.test(String(value || "").normalize("NFKC")),
  hasJapaneseText: (value, songTitle = "") => {
    const text = String(value || "").normalize("NFKC");
    return /[ぁ-ゖァ-ヺーｦ-ﾟ]/u.test(text) || (/[一-龯々〆ヵヶ]/u.test(text) && /[ぁ-ゖァ-ヺーｦ-ﾟ]/u.test(String(songTitle || "").normalize("NFKC")));
  }
};
vm.createContext(context);
vm.runInContext(source.slice(start, end), context);

assert.equal(context.katakanaToHiragana("ヒロイン"), "ひろいん");
assert.equal(context.japaneseKanaToHangul("ひろいん"), "히로인");
assert.equal(context.japaneseKanaToHangul("さくら"), "사쿠라");
assert.equal(context.hasJapaneseKana("ヒロイン"), true);
assert.equal(context.hasJapaneseKana("Hiroin"), false);
assert.equal(context.hasJapaneseText("君"), false, "kanji-only Chinese text must not be misclassified as Japanese");
assert.equal(context.hasJapaneseText("君", "ヒロイン"), true, "kanji-only lines in a known Japanese song must be recognized");
assert.equal(context.hasJapaneseText("夜に駆ける"), true);
assert.equal(context.convertJapaneseLyricLine(null, "ヒロイン"), "히로인",
  "kana-only lyrics must render Korean pronunciation without loading the dictionary");
assert.equal(context.convertJapaneseLyricLine(null, "夜に駆ける"), null,
  "kanji readings must not be guessed when the dictionary is unavailable");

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

(async () => {
  const loaderStart = source.indexOf("const JAPANESE_PRONUNCIATION_CACHE_KEY=");
  const loaderEnd = source.indexOf("function loadJapanesePronunciationCache()", loaderStart);
  assert.ok(loaderStart >= 0 && loaderEnd > loaderStart, "Japanese tokenizer loader must exist");

  const scriptRequests = [];
  const dictionaryRequests = [];
  const loaderContext = {
    window: {},
    setTimeout,
    clearTimeout,
    console,
    document: {
      createElement() {
        return { dataset: {}, remove() {} };
      },
      head: {
        append(script) {
          scriptRequests.push(script.src);
          queueMicrotask(() => {
            if (script.src.includes("cdn.jsdelivr.net")) {
              // Simulate a primary script request that never resolves.
              return;
            }
            loaderContext.window.kuromoji = {
              builder({ dicPath }) {
                dictionaryRequests.push(dicPath);
                return {
                  build(callback) {
                    if (dicPath.includes("cdn.jsdelivr.net")) {
                      // Simulate a primary dictionary request that never calls back.
                      return;
                    }
                    queueMicrotask(() => callback(null, tokenizer));
                  }
                };
              }
            };
            script.onload();
          });
        }
      }
    }
  };
  vm.createContext(loaderContext);
  let loaderSource = source.slice(loaderStart, loaderEnd);
  loaderSource = loaderSource
    .replace("const JAPANESE_KUROMOJI_ATTEMPT_TIMEOUT_MS=12000;", "const JAPANESE_KUROMOJI_ATTEMPT_TIMEOUT_MS=20;")
    .replace("const JAPANESE_KUROMOJI_TOTAL_TIMEOUT_MS=45000;", "const JAPANESE_KUROMOJI_TOTAL_TIMEOUT_MS=1000;");
  vm.runInContext(loaderSource, loaderContext);
  const loadedTokenizer = await loaderContext.loadJapaneseTokenizer();
  assert.equal(loadedTokenizer, tokenizer, "the alternate CDN and dictionary should initialize Kuromoji");
  assert.equal(scriptRequests.length, 2, "the script loader should fall back after the primary CDN fails");
  assert.equal(dictionaryRequests.length, 2, "the dictionary loader should fall back after the primary dictionary fails");
  assert.ok(scriptRequests[1].includes("unpkg.com"), "the secondary script source should be used");
  assert.ok(dictionaryRequests[1].includes("unpkg.com"), "the secondary dictionary source should be used");

  console.log("PASS: Japanese title pronunciation conversion, kana-only fallback, and dual-CDN tokenizer recovery.");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
