const CACHE_PREFIX="music-pwa-";
// YouTube API 발급 안내 창의 드래그 제스처 수정 버전.
const CACHE_VERSION="api-guide-scroll-v194-20261224-1";
const CACHE_NAME=CACHE_PREFIX+CACHE_VERSION;
const APP_SHELL=[
 "./",
 "./index.html",
 "./install.html",
 "./style.css",
 "./app.js?v=api-guide-scroll-v194-20261224-1",
 "./native-updater.js",
 "./japanese-pronunciation-worker.js",
 "./vendor/kuromoji.js",
 "./vendor/kuromoji-dict/base.dat",
 "./vendor/kuromoji-dict/cc.dat",
 "./vendor/kuromoji-dict/check.dat",
 "./vendor/kuromoji-dict/tid.dat",
 "./vendor/kuromoji-dict/tid_map.dat",
 "./vendor/kuromoji-dict/tid_pos.dat",
 "./vendor/kuromoji-dict/unk.dat",
 "./vendor/kuromoji-dict/unk_char.dat",
 "./vendor/kuromoji-dict/unk_compat.dat",
 "./vendor/kuromoji-dict/unk_invoke.dat",
 "./vendor/kuromoji-dict/unk_map.dat",
 "./vendor/kuromoji-dict/unk_pos.dat",
 "./manifest.json",
 "./icons/music-icon.svg",
 "./icons/icon-192.svg",
 "./icons/icon-512.svg"
];

self.addEventListener("message",event=>{
 if(event.data?.type==="SKIP_WAITING")self.skipWaiting();
});

self.addEventListener("install",event=>{
 event.waitUntil((async()=>{
  const cache=await caches.open(CACHE_NAME);
  await Promise.all(APP_SHELL.map(async path=>{
   try{await cache.add(new Request(path,{cache:"reload"}));}catch(error){console.warn("Precache skipped:",path,error);}
  }));
  await self.skipWaiting();
 })());
});

self.addEventListener("activate",event=>{
 event.waitUntil((async()=>{
  const names=await caches.keys();
  await Promise.all(names.filter(name=>name.startsWith(CACHE_PREFIX)&&name!==CACHE_NAME).map(name=>caches.delete(name)));
  await self.clients.claim();
 })());
});

self.addEventListener("fetch",event=>{
 const request=event.request;
 if(request.method!=="GET")return;
 const url=new URL(request.url);
 if(url.origin!==self.location.origin)return;
 if(request.mode==="navigate"||url.pathname.endsWith("/index.html")||url.pathname.endsWith("/install.html")){
  event.respondWith((async()=>{
   try{
    const fresh=await fetch(request,{cache:"no-store"});
    const cache=await caches.open(CACHE_NAME);
    const target=url.pathname.endsWith("/install.html")?"./install.html":"./index.html";
    cache.put(target,fresh.clone()).catch(()=>{});
    return fresh;
   }catch(_){
    const target=url.pathname.endsWith("/install.html")?"./install.html":"./index.html";
    return (await caches.match(target))||Response.error();
   }
  })());
  return;
 }
 event.respondWith((async()=>{
  try{
   const fresh=await fetch(request,{cache:"no-store"});
   if(fresh.ok){
    const cache=await caches.open(CACHE_NAME);
    cache.put(request,fresh.clone()).catch(()=>{});
   }
   return fresh;
  }catch(_){
   return (await caches.match(request))||Response.error();
  }
 })());
});