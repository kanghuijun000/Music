"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const source=fs.readFileSync("app.js","utf8");
const css=fs.readFileSync("style.css","utf8");
assert.match(css, /\.lyric-line,\s*\.lyric-word\{transition:none!important\}/,"lyric rows and word highlights must change without transitions");
assert.match(css, /\.lyric-line\.current\.entering\{animation:none!important;will-change:auto\}/,"current-line entrance animation must be disabled");
function extractFunction(name){
 const start=source.indexOf("function "+name+"(");
 assert.ok(start>=0,"missing "+name);
 const open=source.indexOf("{",start);let depth=0;
 for(let i=open;i<source.length;i++){
  if(source[i]==="{")depth++;
  else if(source[i]==="}"&&--depth===0)return source.slice(start,i+1);
 }
 throw new Error("unclosed "+name);
}
class FakeElement{
 constructor(tag){this.tagName=tag;this.children=[];this.dataset={};this.style={setProperty(){},removeProperty(){}};this.attributes={};this.className="";this._text="";this.parentNode=null;this.removed=false;}
 get textContent(){return this._text;}
 set textContent(value){this._text=String(value);this.children=[];}
 get isConnected(){return Boolean(this.parentNode);}
 append(child){if(child.parentNode){const old=child.parentNode;const at=old.children.indexOf(child);if(at>=0)old.children.splice(at,1);}this.children.push(child);child.parentNode=this;}
 insertBefore(child,before){if(child.parentNode){const old=child.parentNode;const at=old.children.indexOf(child);if(at>=0)old.children.splice(at,1);}const at=before?this.children.indexOf(before):-1;if(at<0)this.children.push(child);else this.children.splice(at,0,child);child.parentNode=this;}
 remove(){if(this.parentNode){const at=this.parentNode.children.indexOf(this);if(at>=0)this.parentNode.children.splice(at,1);this.parentNode=null;}this.removed=true;}
 querySelector(){return null;}
 setAttribute(k,v){this.attributes[k]=v;}
}
const view=new FakeElement("div");
let playerTime=0,timestampComputations=0;
const context={
 document:{createElement:tag=>new FakeElement(tag)},
 el:{lyricsView:view,lyricsStatus:{textContent:"",hidden:false}},
 lyricState:{loading:false,lines:[0,1,2,3,4].map(i=>({time:i,text:"line "+i})),lastIndex:-1,lastWordIndex:-1,plain:""},
 contentTimelineReady:true,ytPlayer:{getCurrentTime:()=>playerTime},
 lyricOffsetSeconds:0,currentVideoId:"test-video",currentLyricsTrack:{title:"Test"},
 lyricLoadToken:1,lyricLastObservedPlayerTime:null,lyricPreviewRenderedToken:0,lyricRenderedLinesRef:null,
 lyricFlowAudit:{renderedRequests:[]},LYRIC_TIMELINE_EPSILON_SECONDS:0,
 getVideoManualAdvanceSeconds:()=>0,getLyricTimelineTime:t=>t,getLyricLineStartTime(line){timestampComputations++;return line.time;},
 getLyricRenderWindow(index,count){const start=index<0?0:Math.min(Math.max(0,index-1),Math.max(0,count-3));return {start,end:Math.min(count,start+3)};},
 hasJapaneseText:()=>false,recordLyricFlow(){},recordPlaybackAuditRender(){},
 getLyricTransitionDuration:()=>180,finiteTimestampSeconds:Number,
 console
};
vm.createContext(context);
vm.runInContext("const lyricTimelineStartsCache=new WeakMap();",context);
vm.runInContext(extractFunction("getLyricTimelineStarts"),context);
vm.runInContext(extractFunction("getLyricLineIndexAtTimelineTime"),context);
const sortedLines=context.lyricState.lines;
assert.equal(context.getLyricLineIndexAtTimelineTime(2.5,sortedLines),2,"binary search must select the latest eligible sorted lyric line");
assert.equal(timestampComputations,5,"effective word-anchored timestamps should be computed once per line");
assert.equal(context.getLyricLineIndexAtTimelineTime(3.5,sortedLines),3,"binary search must advance correctly at later boundaries");
assert.equal(timestampComputations,5,"repeated playback-time lookups must reuse precomputed timestamps");
const unsortedLines=[{time:0},{time:2},{time:1},{time:3}];
assert.equal(context.getLyricLineIndexAtTimelineTime(1.5,unsortedLines),0,"non-monotonic timestamps must retain the legacy sequential boundary behavior");
const invalidLines=[{time:0},{time:NaN},{time:2}];
assert.equal(context.getLyricLineIndexAtTimelineTime(3,invalidLines),0,"an invalid timestamp must preserve the legacy stop-at-first-invalid behavior");
context.lyricState.lines=sortedLines.map(line=>({...line}));
timestampComputations=0;
const rendererSource=extractFunction("renderLyrics");
const timedRendererSource=rendererSource.slice(rendererSource.indexOf("const {start,end}"));
assert.ok(!timedRendererSource.includes("replaceChildren"),"timed transitions must not clear and rebuild the entire lyric view");
vm.runInContext(rendererSource,context);
playerTime=0.1;context.renderLyrics();
assert.equal(timestampComputations,5,"the first render should warm the lyric timeline cache once");
assert.equal(view.children.length,3,"initial render should create the visible three-row window");
const original=new Map(view.children.map(row=>[Number(row.dataset.lyricIndex),row]));
playerTime=1.1;context.renderLyrics();
assert.equal(view.children[0],original.get(0),"unchanged first row should retain its DOM identity");
assert.equal(view.children[1],original.get(1),"unchanged second row should retain its DOM identity");
playerTime=2.1;context.renderLyrics();
assert.equal(view.children.length,3,"the visible window must remain exactly three rows");
assert.equal(view.children[0],original.get(1),"overlapping row 1 should be reused when the window advances");
assert.equal(view.children[1],original.get(2),"overlapping row 2 should be reused when the window advances");
assert.equal(view.children[0].dataset.lyricIndex,"1");
assert.equal(view.children[1].dataset.lyricIndex,"2");
assert.equal(view.children[2].dataset.lyricIndex,"3","only the newly visible row should be created");
assert.equal(view.children[0].className.includes("past"),true,"previous line state should remain correct");
assert.equal(view.children[1].className.includes("current"),true,"current line state should remain correct");
assert.equal(original.get(0).parentNode,null,"rows leaving the visible window should be detached");
assert.equal(timestampComputations,5,"normal line transitions must not recalculate the full lyric timeline");
assert.ok(!rendererSource.includes("getLyricTransitionDuration"),"line rendering must not calculate transition animation timing");
assert.ok(!rendererSource.includes("observedDelta"),"line rendering must not depend on previous polling intervals");
console.log("Lyric render row-reuse and precomputed-timeline regression tests passed.");
