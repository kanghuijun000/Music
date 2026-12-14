"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const source=fs.readFileSync("app.js","utf8");

const detectorStart=source.indexOf("function hasJapaneseKana(");
const detectorEnd=source.indexOf("let japaneseTokenizerWorker",detectorStart);
const converterStart=source.indexOf("function katakanaToHiragana(");
const converterEnd=source.indexOf("function getLyricRenderWindow(",converterStart);
const identityStart=source.indexOf("function getLyricsIdentity(");
const identityEnd=source.indexOf("function expectedTrackIdentity(",identityStart);
assert.ok(detectorStart>=0&&detectorEnd>detectorStart,"Japanese track detector must exist");
assert.ok(converterStart>=0&&converterEnd>converterStart,"Japanese pronunciation implementation must exist");
assert.ok(identityStart>=0&&identityEnd>identityStart,"Song identity parser must exist");

const context={
 lyricState:{lines:[],plain:""},
 currentLyricsTrack:{title:"ヒロイン",artist:"back number"},
 currentVideoId:"U7pccqyUIr8",lyricLoadToken:1,
 localStorage:{getItem(){return null},setItem(){}},
 console,Map,Set,Promise,Array,String,Number,Math,Date,URL,
 extractVideoTitleMetadata(){return {featuredArtists:[],producerNames:[],contextTags:[],versionKey:""};},
 trackText(value){return String(value||"").toLocaleLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu,"");},
 trackSimilarity(a,b){
  const x=String(a||"").toLocaleLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu,"");
  const y=String(b||"").toLocaleLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu,"");
  if(!x||!y)return 0;if(x===y)return 1;if(x.includes(y)||y.includes(x))return Math.min(x.length,y.length)/Math.max(x.length,y.length);
  return 0;
 }
};
vm.createContext(context);
vm.runInContext(source.slice(detectorStart,detectorEnd),context);
vm.runInContext(source.slice(converterStart,converterEnd),context);

assert.equal(context.convertJapaneseLyricLine(null,"ヒロイン"),"히로인");
assert.equal(context.convertJapaneseLyricLine(null,"メール"),"메에루");
assert.equal(context.convertJapaneseLyricLine(null,"さくら"),"사쿠라");
assert.equal(context.convertJapaneseLyricLine(null,"そう"),"소오","Japanese おう long vowels must not be rendered as ou");
assert.equal(context.convertJapaneseLyricLine(null,"きょう"),"쿄오","Japanese よう long vowels must be rendered with a long o");
assert.equal(context.convertJapaneseLyricLine(null,"夜に駆ける"),null,"Kanji must not be guessed without a dictionary");

const aishiteruCombined={tokenize(){return [
 {surface_form:"愛してる",reading:"イトシテル",pos:"動詞"},
 {surface_form:"を",reading:"ヲ",pos:"助詞"},
 {surface_form:"並べて",reading:"ナラベテ",pos:"動詞"},
 {surface_form:"みて",reading:"ミテ",pos:"動詞"}
];}};
const aishiteruSplit={tokenize(){return [
 {surface_form:"愛し",reading:"イトシ",pos:"動詞"},
 {surface_form:"てる",reading:"テル",pos:"助動詞"},
 {surface_form:"を",reading:"ヲ",pos:"助詞"},
 {surface_form:"並べて",reading:"ナラベテ",pos:"動詞"},
 {surface_form:"みて",reading:"ミテ",pos:"動詞"}
];}};
assert.equal(context.convertJapaneseLyricLine(aishiteruCombined,"愛してるを並べてみて"),"아이시테루오나라베테미테",
 "愛してる must use the verb reading あいしてる, not the adjective-derived いとし reading");
assert.equal(context.convertJapaneseLyricLine(aishiteruSplit,"愛してるを並べてみて"),"아이시테루오나라베테미테",
 "愛してる reading override must work when Kuromoji splits the phrase");

// Context selects the pronoun reading 君（きみ） before the human counter 一人.
const kimiHitoriCombined={tokenize(){return [
 {surface_form:"結局",reading:"ケッキョク",pos:"名詞"},
 {surface_form:"君",reading:"クン",pos:"名詞"},
 {surface_form:"一人",reading:"ヒトリ",pos:"名詞"},
 {surface_form:"だった",reading:"ダッタ",pos:"助動詞"},
 {surface_form:"よね",reading:"ヨネ",pos:"助詞"}
];}};
const kimiHitoriSplit={tokenize(){return [
 {surface_form:"結局",reading:"ケッキョク",pos:"名詞"},
 {surface_form:"君",reading:"クン",pos:"名詞"},
 {surface_form:"一",reading:"イチ",pos:"名詞"},
 {surface_form:"人",reading:"ヒト",pos:"名詞"},
 {surface_form:"だった",reading:"ダッタ",pos:"助動詞"},
 {surface_form:"よね",reading:"ヨネ",pos:"助詞"}
];}};
assert.equal(context.convertJapaneseLyricLine(kimiHitoriCombined,"結局君一人だったよね"),"켁쿄쿠키미히토리닷타요네",
 "君一人 must read kimi hitori, not kun hitori");
assert.equal(context.convertJapaneseLyricLine(kimiHitoriSplit,"結局君一人だったよね"),"켁쿄쿠키미히토리닷타요네",
 "君一人 contextual reading must survive split tokens");

// 傍 is read そば in the locative construction 傍に居て.
const sobaCombined={tokenize(){return [
 {surface_form:"離れないで",reading:"ハナレナイデ",pos:"動詞"},
 {surface_form:"傍",reading:"ハタ",pos:"名詞"},
 {surface_form:"に",reading:"ニ",pos:"助詞"},
 {surface_form:"居て",reading:"イテ",pos:"動詞"},
 {surface_form:"くれた",reading:"クレタ",pos:"動詞"},
 {surface_form:"の",reading:"ノ",pos:"助詞"},
 {surface_form:"は",reading:"ハ",pos:"助詞"}
];}};
const sobaSplit={tokenize(){return [
 {surface_form:"離れないで",reading:"ハナレナイデ",pos:"動詞"},
 {surface_form:"傍",reading:"ハタ",pos:"名詞"},
 {surface_form:"に",reading:"ニ",pos:"助詞"},
 {surface_form:"居",reading:"イ",pos:"動詞"},
 {surface_form:"て",reading:"テ",pos:"助詞"},
 {surface_form:"くれた",reading:"クレタ",pos:"動詞"},
 {surface_form:"の",reading:"ノ",pos:"助詞"},
 {surface_form:"は",reading:"ハ",pos:"助詞"}
];}};
assert.equal(context.convertJapaneseLyricLine(sobaCombined,"離れないで 傍に居てくれたのは"),"하나레나이데소바니이테쿠레타노와",
 "傍に must use the contextual locative reading soba");
assert.equal(context.convertJapaneseLyricLine(sobaSplit,"離れないで 傍に居てくれたのは"),"하나레나이데소바니이테쿠레타노와",
 "傍に contextual reading must survive split tokens");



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
// The override is contextual: ordinary 今夜 must retain its dictionary reading.
const ordinaryKonya={tokenize(){return [
 {surface_form:"今夜",reading:"コンヤ",pos:"名詞"},
 {surface_form:"は",reading:"ハ",pos:"助詞"},
 {surface_form:"寒い",reading:"サムイ",pos:"形容詞"}
];}};
assert.equal(context.convertJapaneseLyricLine(ordinaryKonya,"今夜は寒い"),"콘야와사무이");
// The YOASOBI lyric may split after 二人, leaving 今夜 at the start of its own timed line.
const yoruContinuation={tokenize(){return [
 {surface_form:"今夜",reading:"コンヤ",pos:"名詞"},
 {surface_form:"に",reading:"ニ",pos:"助詞"},
 {surface_form:"駆け出していく",reading:"カケダシテイク",pos:"動詞"}
];}};
assert.equal(context.convertJapaneseLyricLine(yoruContinuation,"今夜に駆け出していく"),"이마요루니카케다시테이쿠",
 "the phrase-specific reading must survive when 二人 and 今夜 are split into separate synced lyric rows");
assert.equal(context.convertJapaneseLyricLine(ordinaryKonya,"今夜は寒い"),"콘야와사무이",
 "ordinary 今夜 must keep its dictionary reading outside the target lyric phrase");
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


context.lyricState.lines=[{text:"さくらが咲く"},{text:"春"},{text:"空"},{text:"君"}];
assert.equal(context.hasJapaneseText("春","Heroine"),true,"Kanji-only lines in a Japanese track must be detected");
context.lyricState.lines=[{text:"我爱你"},{text:"春风"},{text:"天空"}];
assert.equal(context.hasJapaneseText("春风","Heroine"),false,"Chinese-only lyrics must not be misclassified as Japanese");
context.lyricState.lines=[{text:"さくらが咲く"},{text:"春"},{text:"空"}];
assert.equal(context.hasJapaneseText("春","Heroine"),true);

const identityContext={
 ...context,
 ARTIST_IDENTITY_ALIASES:[["back number","백넘버"]],
 canonicalArtistIdentity(value){return String(value||"").toLocaleLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu,"");},
 artistIdentityMatches(a,b){return this.canonicalArtistIdentity(a)===this.canonicalArtistIdentity(b);}
};
vm.createContext(identityContext);
vm.runInContext(source.slice(identityStart,identityEnd),identityContext);
const parsed=identityContext.getLyricsIdentity({
 id:"U7pccqyUIr8",
 title:"눈이 예쁘다고 웃는 네가 좋아❄️: 백넘버 - 히로인(ヒロイン) [가사/발음/한글 자막/해석]",
 channelTitle:"한본어 하는 고양이"
});
assert.equal(parsed.title,"히로인","Localized Japanese lyric-video title must resolve to the Japanese song title");
assert.equal(parsed.artist,"백넘버","Localized title must resolve to back number");
assert.ok(parsed.artistAliases.includes("back number"),"Korean and English artist names must be aliases");
assert.ok(parsed.queries.some(q=>q.title==="히로인"&&q.artist==="back number"),"Search must include the canonical artist alias");

const sharedStart=source.indexOf("function findVideoBoundSharedLyricCache(");
const sharedEnd=source.indexOf("function findSharedLyricCache(",sharedStart);
assert.ok(sharedStart>=0&&sharedEnd>sharedStart,"Cross-video lyric recovery implementation must exist");
const sourceVideoItem={
 lines:[{time:12.5,text:"雪が降る"},{time:16.2,text:"毎日"}],
 timingBasis:"video",trackName:"Heroine",artistName:"back number",duration:234,
 videoMetadata:{id:"source-video",title:"back number - Heroine",channelTitle:"back number - Topic",duration:240}
};
const recoveryBox={
 readAllStoredLyricEntries(){return [["source-video",sourceVideoItem]];},
 hasUsableCachedLyrics(item){return Boolean(item&&Array.isArray(item.lines)&&item.lines.length>=2&&item.lines.every(line=>Number.isFinite(Number(line.time))&&String(line.text||"").trim()));},
 sharedLyricCacheMatches(){return true;},
 getLyricsIdentity(video,identifiedTrack){return identifiedTrack
  ?{title:identifiedTrack.title,artist:identifiedTrack.artist,artistAliases:[],titles:[identifiedTrack.title],artistKnown:true}
  :{title:"Heroine",artist:"back number",artistAliases:[],titles:["Heroine"],artistKnown:true};},
 trackSimilarity(){return 1;},
 cachedArtistIdentityNames(){return ["back number"];},
 trackText(value){return String(value||"").toLowerCase();},
 hasJapaneseKana(value){return /[ぁ-ゖァ-ヺーｦ-ﾟ]/u.test(String(value||"").normalize("NFKC"));},
 resolveReferenceVideoSongOffset:async function(video){this.resolvedSource=video;return 12.5;},
 normalizeVideoBoundLyricsToSongTimeline(lines,offset){return lines.map(line=>({...line,time:Number(line.time)-offset}));},
 storeLyricsForVideo(video,item){this.stored={video,item};},
 lyricLoadToken:7,currentVideoId:"target-video",
 lyricState:{lines:[],plain:"",wordSynced:false,loading:true,lastIndex:-1,lastWordIndex:-1},
 setLyricsStatus(value){this.status=value;},
 recordLyricFlow(){},renderLyrics(){},
 console:{warn(){}}
};
const recoveryApi=new Function("box",`with(box){${source.slice(sharedStart,sharedEnd)};return {findVideoBoundSharedLyricCache,recoverVideoBoundSharedLyrics};}`)(recoveryBox);
const pendingShared=recoveryApi.findVideoBoundSharedLyricCache({id:"target-video",title:"Heroine",duration:240});
assert.equal(pendingShared.sourceVideoId,"source-video","Matching song must discover the prior video's timed lyrics");
const identifiedPending=recoveryApi.findVideoBoundSharedLyricCache(
 {id:"target-video-2",title:"unrecognized upload",duration:240},
 {title:"Heroine",artist:"back number"}
);
assert.equal(identifiedPending.sourceVideoId,"source-video","Audio-identified songs must recover lyrics even when video titles are ambiguous");
const koreanOnlyCache={
 lines:[{time:0,text:"안녕하세요"},{time:4,text:"사랑해"}],
 timingBasis:"video",trackName:"Love",artistName:"Korean Singer",duration:200,
 videoMetadata:{id:"korean-source",title:"Korean Singer - Love",channelTitle:"Korean Singer - Topic",duration:210}
};
const koreanBox={
 readAllStoredLyricEntries(){return [["korean-source",koreanOnlyCache]];},
 hasUsableCachedLyrics:item=>Boolean(item?.lines?.length>=2),
 sharedLyricCacheMatches:()=>true,
 getLyricsIdentity:()=>({title:"Love",artist:"Korean Singer",artistAliases:[],titles:["Love"],artistKnown:true}),
 trackSimilarity:()=>1,cachedArtistIdentityNames:()=>["Korean Singer"],trackText:value=>String(value||""),
 hasJapaneseKana:value=>/[ぁ-ゖァ-ヺーｦ-ﾟ]/u.test(String(value||"").normalize("NFKC"))
};
const koreanRecoveryApi=new Function("box",`with(box){${source.slice(sharedStart,sharedEnd)};return {findVideoBoundSharedLyricCache};}`)(koreanBox);
assert.equal(koreanRecoveryApi.findVideoBoundSharedLyricCache({id:"korean-target",title:"Love",duration:210}),null,
 "New cross-video recovery must not alter existing Korean lyric handling");
async function verifyCrossVideoRecovery(){
 const recovered=await recoveryApi.recoverVideoBoundSharedLyrics(
  {id:"target-video",title:"Heroine",channelTitle:"back number - Topic",duration:240},
  pendingShared,7
 );
 assert.equal(recovered,true);
 assert.equal(recoveryBox.stored.item.timingBasis,"catalog","Video-relative lyrics must be normalized before song-level caching");
 assert.equal(recoveryBox.stored.item.sourceVideoId,"source-video");
 assert.equal(recoveryBox.resolvedSource.title,"back number - Heroine","Source fingerprinting must use the verified song identity");
 assert.equal(recoveryBox.lyricState.lines[0].time,0,"Source video intro offset must be removed");
 assert.ok(Math.abs(recoveryBox.lyricState.lines[1].time-3.7)<1e-9,"Normalized cross-video timestamp must preserve the relative offset");
}

async function verifyRealKuromoji(){
 const kuromoji=require("kuromoji");
 const packageMain=require.resolve("kuromoji");
 const dictionaryPath=path.resolve(path.dirname(packageMain),"../dict/");
 assert.ok(fs.existsSync(path.join(dictionaryPath,"base.dat.gz")),"Bundled Kuromoji dictionary must exist");
 const tokenizer=await new Promise((resolve,reject)=>{
  kuromoji.builder({dicPath:dictionaryPath}).build((error,value)=>error?reject(error):resolve(value));
 });
 const real={tokenize(line){return tokenizer.tokenize(line);}};
 // Verify that actual Kuromoji positions can isolate a lyric row from its
 // neighboring rows without assigning a cross-boundary token's full reading.
 const before="君が",target="一人で歩く",after="夜の道",separator="\n";
 const contextualInput=before+separator+target+separator+after;
 const targetStart=before.length+separator.length+1,targetEnd=targetStart+target.length;
 const contextualTokens=tokenizer.tokenize(contextualInput).flatMap(token=>{
  const start=Number(token.word_position);if(!Number.isFinite(start)||start<1)return [];
  const tokenStart=start-1,tokenEnd=tokenStart+String(token.surface_form||"").length;
  if(tokenEnd<=targetStart-1||tokenStart>=targetEnd-1)return [];
  const crosses=tokenStart<targetStart-1||tokenEnd>targetEnd-1;
  const surface=crosses?contextualInput.slice(Math.max(tokenStart,targetStart-1),Math.min(tokenEnd,targetEnd-1)):String(token.surface_form||"");
  return [{surface_form:surface,reading:crosses?"*":String(token.reading||""),pos:String(token.pos||"")}];
 });
 assert.equal(contextualTokens.map(token=>token.surface_form).join(""),target,
  "contextual tokenizer must return only the exact requested lyric row");
 console.log("CONTEXTUAL_HITORI_TOKENS",JSON.stringify(contextualTokens));
 assert.equal(context.convertJapaneseLyricLine({tokenize:()=>contextualTokens},target),"히토리데아루쿠",
  "the generic human-counter rule must render 一人 without a song-specific exception");
 console.log("YOASOBI_REAL_KUROMOJI_TOKENS",JSON.stringify(tokenizer.tokenize("二人今夜に駆け出していく").map(token=>({surface:token.surface_form,reading:token.reading,pos:token.pos}))));
 const cases=[
  ["愛してるを並べてみて","아이시테루오나라베테미테"],
  ["雪が降る","유키가후루"],
  ["毎日","마이니치"],
  ["殆ど","호톤도"],
  ["白い空","시로이소라"],
  ["隣で","토나리데"],
  ["君の毎日","키미노마이니치"],
  ["結局君一人だったよね","켁쿄쿠키미히토리닷타요네"],
  ["離れないで 傍に居てくれたのは","하나레나이데 소바니이테쿠레타노와"],
  ["メール","메에루"],
  ["二人今夜に駆け出していく","후타리이마요루니카케다시테이쿠"]
 ];
 for(const [japanese,expected] of cases){
  const actual=context.convertJapaneseLyricLine(real,japanese);
  assert.equal(actual,expected,"Real Kuromoji reading mismatch for "+japanese);
  assert.ok(!/[ぁ-ゖァ-ヺー一-龯々〆ヵヶ]/u.test(actual),"Unconverted Japanese characters leaked for "+japanese);
 }
 console.log("PASS: real Kuromoji dictionary, whole-track Japanese detection, localized back-number title parsing, kana and kanji readings.");
}
Promise.all([verifyRealKuromoji(),verifyCrossVideoRecovery()]).catch(error=>{console.error(error);process.exitCode=1;});


// The native worker must use the same adjacent-line context contract as PWA,
// while retaining the locally bundled dictionary as its first-choice source.
const nativeWorkerSource=fs.readFileSync("japanese-pronunciation-worker.js","utf8");
assert.ok(nativeWorkerSource.includes('const separator="\\n";'),
 "native worker must use an actual newline separator between adjacent lyric rows");
assert.ok(nativeWorkerSource.includes("contextBefore")&&nativeWorkerSource.includes("contextAfter"),
 "native worker must receive previous and next lyric lines");
assert.ok(nativeWorkerSource.includes("tokenizer.tokenize(input).flatMap")&&nativeWorkerSource.includes("token.word_position"),
 "native worker must tokenize contextual text and isolate the requested lyric row");
assert.ok(nativeWorkerSource.includes("overlapsBoundary")&&nativeWorkerSource.includes('reading:overlapsBoundary?"*":'),
 "native worker must not assign a whole-word reading to a fragment crossing lyric-row boundaries");
assert.ok(nativeWorkerSource.includes("./vendor/kuromoji.js")&&nativeWorkerSource.includes("./vendor/kuromoji-dict/"),
 "native worker must keep its bundled Kuromoji assets ahead of CDN fallback");
assert.ok(source.includes("lyricState.lines[i-1]?.text")&&source.includes("lyricState.lines[i+1]?.text"),
 "native timed lyrics must pass adjacent lyric context");
assert.ok(source.includes("kuromoji-0.1.2-ko-v15-contextual-kanji-readings"),
 "native pronunciation cache must invalidate readings after contextual kanji corrections");
