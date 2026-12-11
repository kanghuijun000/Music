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
// Token boundaries must not break Japanese mora composition.
const splitNdaTokenizer = { tokenize(){ return [
  {surface_form:"いろ",reading:"イロ",pos:"名詞"},
  {surface_form:"ん",reading:"ン",pos:"助詞"},
  {surface_form:"だ",reading:"ダ",pos:"助動詞"}
]; }};
const combinedNdaTokenizer = { tokenize(){ return [
  {surface_form:"いろんだ",reading:"イロンダ",pos:"名詞"}
]; }};
assert.equal(context.convertJapaneseLyricLine(splitNdaTokenizer,"いろんだ"),"이론다",
  "ん followed by だ must be composed across tokenizer boundaries without a detached ㄴ");
assert.equal(context.convertJapaneseLyricLine(splitNdaTokenizer,"いろんだ"),
  context.convertJapaneseLyricLine(combinedNdaTokenizer,"いろんだ"),
  "split and combined tokenization must produce identical pronunciation");
const splitSokuonTokenizer = { tokenize(){ return [
  {surface_form:"ま",reading:"マ",pos:"名詞"},
  {surface_form:"っ",reading:"ッ",pos:"記号"},
  {surface_form:"て",reading:"テ",pos:"助詞"}
]; }};
assert.equal(context.convertJapaneseLyricLine(splitSokuonTokenizer,"まって"),"맛테",
  "っ must attach to the preceding Hangul syllable even when Kuromoji splits it into a separate token");
assert.ok(!/[ㄱ-ㅎㅏ-ㅣ]/u.test(context.convertJapaneseLyricLine(splitSokuonTokenizer,"まって")),
  "pronunciation must not contain detached Korean jamo");
const kimiTokenizer = { tokenize(){ return [
  {surface_form:"全部",reading:"ゼンブ",pos:"名詞"},
  {surface_form:"君",reading:"クン",pos:"名詞"},
  {surface_form:"が",reading:"ガ",pos:"助詞"},
  {surface_form:"いい",reading:"イイ",pos:"形容詞"}
]; }};
assert.equal(context.convertJapaneseLyricLine(kimiTokenizer,"全部君がいい"),"젬부키미가이이",
  "君 in the lyric context 君が must use kimi, not the dictionary's kun reading");
const unresolvedTokenizer = { tokenize(){ return [
  {surface_form:"君",reading:"キミ",pos:"名詞"},
  {surface_form:"謎語",reading:"*",pos:"名詞"},
  {surface_form:"だ",reading:"ダ",pos:"助動詞"}
]; }};
assert.equal(context.convertJapaneseLyricLine(unresolvedTokenizer,"君謎語だ"),null,
  "a line with an unresolved kanji token must not emit a misleading partial pronunciation");
assert.equal(context.convertJapaneseLyricLine(null, "メール"), "메에루",
  "Japanese long-vowel mark ー must extend the preceding vowel without inserting an extra consonant");

const imaTonariTokenizer = {
  tokenize() {
    return [
      { surface_form: "ああ", reading: "アア", pos: "感動詞" },
      { surface_form: "今", reading: "コン", pos: "名詞" },
      { surface_form: "隣", reading: "トナリ", pos: "名詞" },
      { surface_form: "で", reading: "デ", pos: "助詞" }
    ];
  }
};
assert.equal(context.convertJapaneseLyricLine(imaTonariTokenizer, "ああ今隣で"), "아아이마토나리데",
  "今 must use the contextual reading ima before 隣 in the lyric phrase ああ今隣で");

const combinedImaTonariTokenizer = {
  tokenize() {
    return [
      { surface_form: "ああ", reading: "アア", pos: "感動詞" },
      { surface_form: "今隣", reading: "コントナリ", pos: "名詞" },
      { surface_form: "で", reading: "デ", pos: "助詞" }
    ];
  }
};
assert.equal(context.convertJapaneseLyricLine(combinedImaTonariTokenizer, "ああ今隣で"), "아아이마토나리데",
  "the contextual 今隣 reading must also work when Kuromoji groups the phrase into one token");
assert.equal(context.hasJapaneseKana("ヒロイン"), true);
assert.equal(context.hasJapaneseKana("Hiroin"), false);
assert.equal(context.hasJapaneseText("君"), false, "kanji-only Chinese text must not be misclassified as Japanese");
assert.equal(context.hasJapaneseText("君", "ヒロイン"), true, "kanji-only lines in a known Japanese song must be recognized");
assert.equal(context.hasJapaneseText("夜に駆ける"), true);
assert.equal(context.convertJapaneseLyricLine(null, "ヒロイン"), "히로인",
  "kana-only lyrics must render Korean pronunciation without loading the dictionary");
assert.equal(context.convertJapaneseLyricLine(null, "夜に駆ける"), null,
  "kanji readings must not be guessed when the dictionary is unavailable");

// YOASOBI 夜に駆ける: contextual readings must survive combined and split tokens.
const yoruCombined={tokenize(){return [
 {surface_form:"二人",reading:"ニニン",pos:"名詞"},{surface_form:"今",reading:"コン",pos:"名詞"},
 {surface_form:"、",reading:"、",pos:"記号"},{surface_form:"夜",reading:"ヨル",pos:"名詞"},
 {surface_form:"に",reading:"ニ",pos:"助詞"},{surface_form:"駆け出していく",reading:"カケダシテイク",pos:"動詞"}
];}};
const yoruSplit={tokenize(){return [
 {surface_form:"二",reading:"ニ",pos:"名詞"},{surface_form:"人",reading:"ニン",pos:"名詞"},
 {surface_form:"今",reading:"コン",pos:"名詞"},{surface_form:"、",reading:"、",pos:"記号"},
 {surface_form:"夜",reading:"ヨル",pos:"名詞"},{surface_form:"に",reading:"ニ",pos:"助詞"},
 {surface_form:"駆け出していく",reading:"カケダシテイク",pos:"動詞"}
];}};
assert.equal(context.convertJapaneseLyricLine(yoruCombined,"二人今、夜に駆け出していく"),"후타리이마、요루니카케다시테이쿠");
assert.equal(context.convertJapaneseLyricLine(yoruSplit,"二人今、夜に駆け出していく"),"후타리이마、요루니카케다시테이쿠");
// Actual lyric form: Kuromoji may return 今夜 as one token (reading コンヤ).
const yoruImayoruCombined={tokenize(){return [
 {surface_form:"二人",reading:"ニニン",pos:"名詞"},
 {surface_form:"今夜",reading:"コンヤ",pos:"名詞"},
 {surface_form:"に",reading:"ニ",pos:"助詞"},
 {surface_form:"駆け出していく",reading:"カケダシテイク",pos:"動詞"}
];}};
const yoruImayoruSplit={tokenize(){return [
 {surface_form:"二",reading:"ニ",pos:"名詞"},{surface_form:"人",reading:"ニン",pos:"名詞"},
 {surface_form:"今",reading:"コン",pos:"名詞"},{surface_form:"夜",reading:"ヨル",pos:"名詞"},
 {surface_form:"に",reading:"ニ",pos:"助詞"},
 {surface_form:"駆け出していく",reading:"カケダシテイク",pos:"動詞"}
];}};
assert.equal(context.convertJapaneseLyricLine(yoruImayoruCombined,"二人今夜に駆け出していく"),"후타리이마요루니카케다시테이쿠");
assert.equal(context.convertJapaneseLyricLine(yoruImayoruSplit,"二人今夜に駆け出していく"),"후타리이마요루니카케다시테이쿠");
const asuCombined={tokenize(){return [
 {surface_form:"思い付く",reading:"オモイツク",pos:"動詞"},{surface_form:"限り",reading:"カギリ",pos:"名詞"},
 {surface_form:"眩しい",reading:"マブシイ",pos:"形容詞"},{surface_form:"明日",reading:"アシタ",pos:"名詞"},
 {surface_form:"を",reading:"ヲ",pos:"助詞"}
];}};
const asuSplit={tokenize(){return [
 {surface_form:"思い付く",reading:"オモイツク",pos:"動詞"},{surface_form:"限り",reading:"カギリ",pos:"名詞"},
 {surface_form:"眩しい",reading:"マブシイ",pos:"形容詞"},{surface_form:"明",reading:"メイ",pos:"名詞"},
 {surface_form:"日",reading:"ニチ",pos:"名詞"},{surface_form:"を",reading:"ヲ",pos:"助詞"}
];}};
assert.equal(context.convertJapaneseLyricLine(asuCombined,"思い付く限り眩しい明日を"),"오모이츠쿠카기리마부시이아스오");
assert.equal(context.convertJapaneseLyricLine(asuSplit,"思い付く限り眩しい明日を"),"오모이츠쿠카기리마부시이아스오");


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
assert.equal(context.convertJapaneseLyricLine(tokenizer, "君と歩くよ"), null,
  "a line with an unknown kanji reading must not display a misleading mixed-script pronunciation");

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

const futariTokenizer = {
  tokenize() {
    return [
      { surface_form: "二人", reading: "ニニン", pos: "名詞" },
      { surface_form: "だけ", reading: "ダケ", pos: "助詞" },
      { surface_form: "の", reading: "ノ", pos: "助詞" }
    ];
  }
};
const hitoriTokenizer={tokenize(){return [
 {surface_form:"一人",reading:"イチニン",pos:"名詞"},
 {surface_form:"で",reading:"デ",pos:"助詞"},
 {surface_form:"歩く",reading:"アルク",pos:"動詞"}
];}};
assert.equal(context.convertJapaneseLyricLine(hitoriTokenizer,"一人で歩く"),"히토리데아루쿠",
 "the generic human-counting counter rule must resolve 一人 without a song-specific exception");
const splitHitoriTokenizer={tokenize(){return [
 {surface_form:"一",reading:"イチ",pos:"名詞"},
 {surface_form:"人",reading:"ニン",pos:"名詞"},
 {surface_form:"で",reading:"デ",pos:"助詞"}
];}};
assert.equal(context.convertJapaneseLyricLine(splitHitoriTokenizer,"一人で"),"히토리데",
 "human-counter readings must work when Kuromoji splits the number and 人 tokens");
const firstPersonTokenizer={tokenize(){return [
 {surface_form:"一人称",reading:"イチニンショウ",pos:"名詞"}
];}};
assert.equal(context.convertJapaneseLyricLine(firstPersonTokenizer,"一人称"),"이치닌쇼오",
 "the generic 人 counter rule must not rewrite 一人称");
assert.equal(context.convertJapaneseLyricLine(futariTokenizer, "二人だけの"), "후타리다케노",
  "the common people-counting phrase 二人 must use the natural reading futari, not nin-nin");
const splitFutariTokenizer = {
  tokenize() {
    return [
      { surface_form: "二", reading: "ニ", pos: "名詞" },
      { surface_form: "人", reading: "ニン", pos: "名詞" },
      { surface_form: "で", reading: "デ", pos: "助詞" }
    ];
  }
};
assert.equal(context.convertJapaneseLyricLine(splitFutariTokenizer, "二人で"), "후타리데",
  "the 二人 reading override must also work when the dictionary splits the compound");

// Context overrides are intentionally narrow: do not rewrite unrelated 今夜 or 明日.
const unrelatedImaYoru={tokenize(){return [{surface_form:"今夜",reading:"コンヤ",pos:"名詞"}];}};
assert.equal(context.convertJapaneseLyricLine(unrelatedImaYoru,"今夜"),"콘야",
  "the 夜に駆ける 今→いま rule must not rewrite standalone 今夜");
const unrelatedAshita={tokenize(){return [
 {surface_form:"明日",reading:"アシタ",pos:"名詞"},{surface_form:"が",reading:"ガ",pos:"助詞"},
 {surface_form:"来る",reading:"クル",pos:"動詞"}
];}};
assert.equal(context.convertJapaneseLyricLine(unrelatedAshita,"明日が来る"),"아시타가쿠루",
  "the 眩しい明日→あす rule must not rewrite unrelated 明日 contexts");
// PWA must reuse verified Japanese timed lyrics across matching uploads,
// but only after converting source-video timestamps into song-relative time.
const crossVideoStart=source.indexOf("function findVideoBoundSharedLyricCache(");
const crossVideoEnd=source.indexOf("function findSharedLyricCache(",crossVideoStart);
assert.ok(crossVideoStart>=0&&crossVideoEnd>crossVideoStart,"PWA cross-video Japanese lyric recovery must exist");
const sourceVideoItem={lines:[{time:12.5,text:"夜に駆ける"},{time:16.2,text:"二人今、夜に駆け出していく"}],timingBasis:"video",trackName:"夜に駆ける",artistName:"YOASOBI",duration:200,videoMetadata:{id:"source-video",title:"YOASOBI - 夜に駆ける",channelTitle:"YOASOBI - Topic",duration:210}};
const recoveryBox={
 readAllStoredLyricEntries(){return [["source-video",sourceVideoItem]];},
 getLyricsIdentity(video,identified){return {title:identified?.title||"夜に駆ける",artist:identified?.artist||"YOASOBI",artistAliases:[],titles:["夜に駆ける"],artistKnown:true};},
 hasJapaneseKana(value){return /[ぁ-ゖァ-ヺーｦ-ﾟ]/u.test(String(value||"").normalize("NFKC"));},
 hasUsableCachedLyrics(item){return Boolean(item&&Array.isArray(item.lines)&&item.lines.length>=2&&item.lines.every(line=>line&&Number.isFinite(Number(line.time))&&Number(line.time)>=0&&String(line.text||"").trim()));},
 sharedLyricCacheMatches(){return true;},trackSimilarity(){return 1;},cachedArtistIdentityNames(){return ["YOASOBI"];},
 resolveReferenceVideoSongOffset:async()=>12.5,
 normalizeVideoBoundLyricsToSongTimeline(lines,offset){return lines.map(line=>({...line,time:Number(line.time)-offset}));},
 storeLyricsForVideo(video,item){this.stored={video,item};},
 lyricLoadToken:7,currentVideoId:"target-video",lyricState:{lines:[],plain:"",wordSynced:false,loading:true,lastIndex:-1,lastWordIndex:-1},
 currentLyricsTrack:null,setLyricsStatus(value){this.status=value;},recordLyricFlow(){},renderLyrics(){this.rendered=true;},console:{warn(){}}
};
const recoveryApi=new Function("box",`with(box){${source.slice(crossVideoStart,crossVideoEnd)};return {findVideoBoundSharedLyricCache,recoverVideoBoundSharedLyrics};}`)(recoveryBox);
const pendingCrossVideo=recoveryApi.findVideoBoundSharedLyricCache({id:"target-video",title:"夜に駆ける",channelTitle:"YOASOBI - Topic",duration:210},{title:"夜に駆ける",artist:"YOASOBI"});
assert.equal(pendingCrossVideo.sourceVideoId,"source-video","same Japanese song must find its prior video-bound lyric cache");
const koreanCacheBox={...recoveryBox,
 readAllStoredLyricEntries(){return [["korean-source",{lines:[{time:0,text:"안녕하세요"},{time:4,text:"사랑해"}],timingBasis:"video",trackName:"Love",artistName:"Korean Singer",videoMetadata:{id:"korean-source",title:"Korean Singer - Love",channelTitle:"Korean Singer - Topic",duration:210}}]];},
 getLyricsIdentity(){return {title:"Love",artist:"Korean Singer",artistAliases:[],titles:["Love"],artistKnown:true};}
};
const koreanCacheApi=new Function("box",`with(box){${source.slice(crossVideoStart,crossVideoEnd)};return {findVideoBoundSharedLyricCache};}`)(koreanCacheBox);
assert.equal(koreanCacheApi.findVideoBoundSharedLyricCache({id:"korean-target",title:"Love",channelTitle:"Korean Singer - Topic",duration:210}),null,
 "cross-video Japanese cache recovery must not alter existing Korean-only lyric handling");

(async()=>{
 const recovered=await recoveryApi.recoverVideoBoundSharedLyrics({id:"target-video",title:"new upload",channelTitle:"YOASOBI - Topic",duration:210},pendingCrossVideo,7);
 assert.equal(recovered,true);assert.equal(recoveryBox.stored.item.timingBasis,"catalog");
 assert.equal(recoveryBox.lyricState.lines[0].time,0);assert.ok(Math.abs(recoveryBox.lyricState.lines[1].time-3.7)<1e-9);
 assert.equal(recoveryBox.rendered,true);
 console.log("PASS: PWA cross-video Japanese lyric cache recovery uses song-relative timestamps.");
})().catch(error=>{console.error(error);process.exitCode=1;});
const attachStart = source.indexOf("function attachJapanesePronunciation(");
const attachEnd = source.indexOf("function renderLyrics()", attachStart);
assert.ok(attachStart >= 0 && attachEnd > attachStart, "Japanese pronunciation attachment logic must exist");
const attachSource = source.slice(attachStart, attachEnd);
assert.ok(
  attachSource.includes("if(currentVideoId!==videoId||lyricLoadToken!==requestToken)return;"),
  "stale video/request results must still be rejected"
);
assert.ok(
  attachSource.indexOf("saveJapanesePronunciation(line,pronunciation,videoId)") <
    attachSource.indexOf("append(pronunciation)"),
  "pronunciation must be cached before attempting to append to a transient lyric row"
);
assert.ok(
  !attachSource.includes("lyricLoadToken!==requestToken||!row.isConnected"),
  "a detached lyric row must not discard a valid result for the active song"
);
assert.ok(
  attachSource.includes("Array.from(el.lyricsView.children).filter(candidate=>candidate.dataset.lyricSource===line)"),
  "a completed pronunciation must attach to the current matching row after the three-line window is recreated"
);

const renderStart = source.indexOf("function renderLyrics(){");
const renderEnd = source.indexOf("function auditExpectedLineIndex", renderStart);
assert.ok(renderStart >= 0 && renderEnd > renderStart, "lyric renderer must exist");
const renderSource = source.slice(renderStart, renderEnd);
assert.ok(
  renderSource.includes("lyricRenderedLinesRef===lyricState.lines"),
  "renderer must redraw when a new lyric array arrives even if the current line index is unchanged"
);
const windowStart = source.indexOf("function getLyricRenderWindow(");
const windowEnd = source.indexOf("function renderLyrics()", windowStart);
assert.ok(windowStart >= 0 && windowEnd > windowStart, "three-row lyric window helper must exist");
const windowContext = {};
vm.createContext(windowContext);
vm.runInContext(source.slice(windowStart, windowEnd), windowContext);
for (const [index, expected] of [[-1, [0, 3]], [0, [0, 3]], [1, [0, 3]], [2, [1, 4]], [55, [53, 56]]]) {
  const actual = windowContext.getLyricRenderWindow(index, 56);
  assert.deepEqual([actual.start, actual.end], expected,
    "three lyric rows must remain visible at timeline index " + index);
}
assert.deepEqual(
  [windowContext.getLyricRenderWindow(0, 2).start, windowContext.getLyricRenderWindow(0, 2).end],
  [0, 2],
  "short lyric tracks must render all available rows without inventing lines"
);
(async () => {
  // Reproduce the live-playback race: the row that requested pronunciation is
  // replaced before the worker resolves. The current matching row must receive it.
  const oldRow = { isConnected: false, parentElement: null, dataset: { lyricSource: "夜に駆ける" } };
  const currentRow = {
    dataset: { lyricSource: "夜に駆ける" },
    children: [],
    querySelector(selector) { return this.children.find(child => child.className === "lyric-pronunciation") || null; },
    append(child) { this.children.push(child); }
  };
  const fakeDocument = { createElement() { return { className: "", attributes: {}, setAttribute(k,v){this.attributes[k]=v;}, textContent: "" }; } };
  const attachContext = {
    getCachedJapanesePronunciation: () => "",
    currentVideoId: "video-1",
    lyricLoadToken: 7,
    el: { lyricsView: { children: [currentRow] } },
    document: fakeDocument,
    requestJapaneseTokens: () => Promise.resolve([{ surface_form: "夜", reading: "ヨル", pos: "名詞" }]),
    requestJapaneseTokensWithRetry: () => Promise.resolve([{ surface_form: "夜", reading: "ヨル", pos: "名詞" }]),
    japanesePronunciationTasks: new Set(),
    convertJapaneseLyricLine: () => "요루니카케루",
    saveJapanesePronunciation: () => {},
    console
  };
  vm.createContext(attachContext);
  vm.runInContext(attachSource, attachContext);
  attachContext.attachJapanesePronunciation(oldRow, "夜に駆ける", "video-1", 7);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(currentRow.children.length, 1,
    "pronunciation must attach to the current row even after the original row was replaced");
  assert.equal(currentRow.children[0].textContent, "요루니카케루");
  console.log("PASS: asynchronous pronunciation survives live three-row DOM replacement.");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

assert.ok(source.includes("const normalizedText=text.normalize(\"NFKC\")") &&
  source.includes("test(normalizedText)"),
  "full-track audit must normalize compatibility kanji before deciding whether Kuromoji is required");
assert.ok(source.includes("async auditAllJapanesePronunciations()"),
  "QA must audit every Japanese timed lyric line, not only the three visible rows");
assert.ok(source.includes("attempt<3&&!pronunciation") && source.includes("unresolved_after_three_attempts"),
  "full-track QA must retry transient worker failures but still report persistent unresolved readings");
assert.ok(source.includes("counts.detachedJamo") && source.includes("counts.remainingJapaneseScript"),
  "full-track QA must detect detached Korean jamo and unresolved Japanese script");
assert.ok(
  source.includes("setTimelineTime(seconds)") && source.includes("qaTimelineOverride!==null"),
  "QA must advance the real renderer with a virtual clock instead of relying on YouTube autoplay"
);
assert.ok(
  source.includes("waitForPronunciations(timeoutMs=110000)") && source.includes("japanesePronunciationTasks"),
  "QA must wait for asynchronous Japanese pronunciation tasks before evaluating the UI"
);

assert.ok(
  source.includes("renderedLineCount:lyricRows.length") &&
    source.includes("currentRenderedLineCount:lyricRows.filter(row=>row.classList.contains(\"current\")).length"),
  "browser QA snapshot must report the actual visible lyric row count and highlighted row count"
);

(async () => {
  const workerSource = fs.readFileSync("japanese-pronunciation-worker.js", "utf8");
  assert.ok(source.includes('new Worker(new URL("japanese-pronunciation-worker.js",location.href))'),
    "Japanese dictionary work must run in a dedicated worker");
  assert.ok(source.includes("const task=requestJapaneseTokensWithRetry(line,contextBefore,contextAfter).then(tokens=>"),
    "the UI must await worker token results without blocking rendering");
  assert.ok(source.includes("function requestJapaneseTokensWithRetry(line,contextBefore="),
    "PWA must retry a transient tokenizer failure once, matching native behavior");
  const requestStart = source.indexOf("function requestJapaneseTokens(line,contextBefore=\"\",contextAfter=\"\"){");
  const requestEnd = source.indexOf("\nfunction loadJapanesePronunciationCache", requestStart);
  const requestSource = source.slice(requestStart, requestEnd);
  const workerTimeoutMatch = requestSource.match(/},(\d+)\);/);
  assert.ok(workerTimeoutMatch && Number(workerTimeoutMatch[1]) >= 95000,
    "the main thread must not discard a pronunciation request before both 45s dictionary CDN attempts can finish");
  assert.ok(workerSource.includes("}},45000);"),
    "each dictionary CDN attempt must retain its bounded 45s initialization timeout");
  assert.ok(source.includes("async waitForPronunciations(timeoutMs=110000)") &&
    source.includes("Math.min(110000,Number(timeoutMs)||110000)"),
    "the visual audit must wait longer than the maximum two-source tokenizer initialization path");
  const visualAuditSource = fs.readFileSync("tools/japanese_lyrics_visual_audit.py", "utf8");
  assert.ok(visualAuditSource.includes("waitForPronunciations(110000)"),
    "the visual audit must wait through the complete two-CDN dictionary fallback window");
  assert.ok(workerSource.includes("importScripts(source.script)"),
    "the worker must load Kuromoji independently of the main UI thread");
  const normalizeStart = workerSource.indexOf("function normalizeJapaneseTokenizerInput(");
  const normalizeEnd = workerSource.indexOf("\n}", normalizeStart) + 2;
  assert.ok(normalizeStart >= 0 && normalizeEnd > normalizeStart,
    "the worker must normalize compatibility characters before dictionary lookup");
  const normalizeContext = {};
  vm.createContext(normalizeContext);
  vm.runInContext(workerSource.slice(normalizeStart, normalizeEnd), normalizeContext);
  assert.equal(normalizeContext.normalizeJapaneseTokenizerInput("⼆⼈だけの空と⽇"),
    "二人だけの空と日",
    "Kangxi radical forms in Japanese lyric sources must become standard kanji before tokenization");
  assert.ok(workerSource.includes("tokenizer.tokenize(input).flatMap") && workerSource.includes("normalizeJapaneseTokenizerInput(line)"),
    "the worker must tokenize normalized Japanese text and return serializable readings");
  assert.ok(source.includes('const JAPANESE_PRONUNCIATION_VERSION="kuromoji-0.1.2-ko-v11-track-context"'),
    "old partial readings must be invalidated after normalization changes");
  assert.ok(workerSource.includes("self.postMessage({id,tokens,contextual:true})"),
    "the worker must return token results to the matching request");
  assert.ok(!source.includes("function loadJapaneseTokenizer()"),
    "the main thread must not initialize or parse the Kuromoji dictionary");
  console.log("PASS: Japanese pronunciation conversion and off-main-thread tokenizer isolation.");

// Context-window regression: the worker must tokenize adjacent lyric lines as
// one bounded context while returning only target-line tokens.
const contextWorker = fs.readFileSync("japanese-pronunciation-worker.js", "utf8");
assert.ok(contextWorker.includes("contextBefore") && contextWorker.includes("contextAfter"),
  "worker must accept neighboring lyric-line context");
assert.ok(contextWorker.includes("tokenizer.tokenize(input).flatMap"),
  "worker must tokenize the contextual window and safely isolate the target lyric row");
assert.ok(contextWorker.includes("token.word_position") && contextWorker.includes("targetStart") && contextWorker.includes("targetEnd"),
  "worker must use source positions to isolate target-line tokens");
assert.ok(contextWorker.includes("overlapsBoundary") && contextWorker.includes('reading:overlapsBoundary?"*":'),
  "worker must not assign a whole-word reading to a fragment crossing lyric-row boundaries");
assert.ok(contextWorker.includes("basic_form") && contextWorker.includes("conjugated_form"),
  "worker must preserve lexical and inflection metadata for context-aware reading resolution");
assert.ok(source.includes("lyricState.lines[i-1]?.text||\"\"") &&
  source.includes("lyricState.lines[i+1]?.text||\"\""),
  "synced lyric pronunciation requests must include previous and next lyric lines");
assert.ok(source.includes("kuromoji-0.1.2-ko-v11-track-context"),
  "contextual pronunciation cache must invalidate prior isolated-line readings");

})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
