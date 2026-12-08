let tokenizerPromise=null;
const SOURCES=[
 // Native APKs ship Kuromoji and its dictionary locally so readings do not
 // depend on third-party CDN availability inside Android WebView.
 {script:new URL("./vendor/kuromoji.js",self.location.href).href,dict:new URL("./vendor/kuromoji-dict/",self.location.href).href},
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
 const {id,line}=event.data||{};
 if(!id)return;
 try{
  const tokenizer=await buildTokenizer();
  const tokens=tokenizer.tokenize(normalizeJapaneseTokenizerInput(line)).map(token=>({
   surface_form:String(token.surface_form||""),
   reading:String(token.reading||""),
   pos:String(token.pos||"")
  }));
  self.postMessage({id,tokens});
 }catch(error){self.postMessage({id,error:String(error?.message||error)});}
};
