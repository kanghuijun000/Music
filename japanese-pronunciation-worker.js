let tokenizerPromise=null;
const SOURCES=[
 // Native APKs ship Kuromoji and its dictionary locally so readings do not
 // depend on third-party CDN availability inside Android WebView.
 {script:new URL("./vendor/kuromoji.js",self.location.href).href,dict:"./vendor/kuromoji-dict/"},
 {script:"https://cdn.jsdelivr.net/npm/kuromoji@0.1.2/build/kuromoji.js",dict:"https://cdn.jsdelivr.net/npm/kuromoji@0.1.2/dict/"},
 {script:"https://unpkg.com/kuromoji@0.1.2/build/kuromoji.js",dict:"https://unpkg.com/kuromoji@0.1.2/dict/"}
];
function normalizeJapaneseTokenizerInput(value){
 return String(value||"").normalize("NFKC");
}
function buildTokenizer(){
 if(tokenizerPromise)return tokenizerPromise;
 tokenizerPromise=(async()=>{
  let lastError=null;
  for(const source of SOURCES){
   try{
    if(!self.kuromoji?.builder)importScripts(source.script);
    if(!self.kuromoji?.builder)throw new Error("Kuromoji library unavailable");
    const tokenizer=await new Promise((resolve,reject)=>{
     let settled=false;
     const timer=setTimeout(()=>{if(!settled){settled=true;reject(new Error("Dictionary initialization timed out"));}},45000);
     try{
      self.kuromoji.builder({dicPath:source.dict}).build((error,value)=>{
       if(settled)return;settled=true;clearTimeout(timer);
       if(error||!value)reject(error||new Error("Dictionary unavailable"));else resolve(value);
      });
     }catch(error){if(!settled){settled=true;clearTimeout(timer);reject(error);}}
    });
    return tokenizer;
   }catch(error){lastError=error;self.kuromoji=null;}
  }
  throw lastError||new Error("Japanese dictionary unavailable");
 })().catch(error=>{tokenizerPromise=null;throw error;});
 return tokenizerPromise;
}
self.onmessage=async event=>{
 const {id,line,contextBefore="",contextAfter=""}=event.data||{};
 if(!id)return;
 try{
  const tokenizer=await buildTokenizer();
  const target=normalizeJapaneseTokenizerInput(line);
  const before=normalizeJapaneseTokenizerInput(contextBefore);
  const after=normalizeJapaneseTokenizerInput(contextAfter);
  const separator="\\n";
  const input=before+separator+target+separator+after;
  const targetStart=before.length+separator.length+1;
  const targetEnd=targetStart+target.length;
  const tokens=tokenizer.tokenize(input).filter(token=>{
   const start=Number(token.word_position);
   if(!Number.isFinite(start)||start<1)return false;
   const end=start+String(token.surface_form||"").length;
   return end>targetStart&&start<targetEnd;
  }).map(token=>({
   surface_form:String(token.surface_form||""),
   reading:String(token.reading||""),
   pos:String(token.pos||""),
   pos_detail_1:String(token.pos_detail_1||""),
   basic_form:String(token.basic_form||""),
   conjugated_form:String(token.conjugated_form||""),
   conjugated_type:String(token.conjugated_type||"")
  }));
  self.postMessage({id,tokens,contextual:true});
 }catch(error){self.postMessage({id,error:String(error?.message||error)});}
};
