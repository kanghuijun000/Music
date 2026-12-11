(function(){
 "use strict";
 const OWNER="kanghuijun000", REPO="Music";
 const API="https://api.github.com/repos/"+OWNER+"/"+REPO+"/releases/latest";
 const PLUGIN_NAME="MusicUpdater";
 let dismissedThisSession=false, activeDownloadId=null, activeRelease=null, pollHandle=null, dialog=null;
 let statusNode=null, progressNode=null, actionNode=null;
 function plugin(){return window.Capacitor?.Plugins?.[PLUGIN_NAME]||null;}
 function compareVersions(a,b){const x=String(a).split(".").map(Number),y=String(b).split(".").map(Number);for(let i=0;i<Math.max(x.length,y.length);i++){const p=x[i]||0,q=y[i]||0;if(p!==q)return p-q;}return 0;}
 function versionFromTag(tag){const m=String(tag||"").match(/^v?(\d+(?:\.\d+)*)$/i);return m?m[1]:null;}
 function makeDialog(){
  if(dialog)return;
  const style=document.createElement("style");
  style.textContent="#musicUpdateDialog{width:min(440px,calc(100% - 28px));max-height:min(82dvh,680px);padding:22px;border:1px solid #ffffff24;border-radius:20px;background:#17171d;color:#f7f7f9;box-shadow:0 24px 90px #000b}#musicUpdateDialog::backdrop{background:#030408c9;backdrop-filter:blur(5px)}#musicUpdateDialog .mu-kicker{font-size:10px;letter-spacing:1.5px;color:#ff7189;font-weight:800}#musicUpdateDialog h2{margin:9px 0 7px;font-size:21px}#musicUpdateDialog .mu-copy{margin:0;color:#aaaab5;font-size:12px;line-height:1.7}#musicUpdateDialog .mu-version{margin:17px 0 10px;padding:12px;border:1px solid #ffffff17;border-radius:12px;background:#ffffff06;font-size:12px}#musicUpdateDialog .mu-notes{max-height:150px;overflow:auto;margin-top:10px;color:#c6c6cf;font-size:11px;line-height:1.65;white-space:pre-wrap;overflow-wrap:anywhere}#musicUpdateDialog .mu-progress{height:7px;margin:16px 0 7px;overflow:hidden;border-radius:8px;background:#ffffff18}#musicUpdateDialog .mu-progress>span{display:block;width:0;height:100%;border-radius:8px;background:#fa2d55;transition:width .2s}#musicUpdateDialog .mu-status{min-height:18px;margin:8px 0;color:#c6c6cf;font-size:11px}#musicUpdateDialog .mu-actions{display:flex;gap:9px;margin-top:18px}#musicUpdateDialog button{min-height:43px;padding:0 14px;border:1px solid #ffffff22;border-radius:11px;background:#ffffff08;color:#eee;font-size:12px;font-weight:750}#musicUpdateDialog button.mu-primary{flex:1;border-color:#fa2d55;background:#fa2d55;color:#fff}#musicUpdateDialog button:disabled{opacity:.45}";
  document.head.append(style);
  dialog=document.createElement("dialog");dialog.id="musicUpdateDialog";
  dialog.innerHTML='<div class="mu-kicker">MUSIC UPDATE</div><h2>새로운 버전이 있어요</h2><p class="mu-copy">업데이트를 설치하면 새로운 기능과 개선 사항을 사용할 수 있어요. 지금 하지 않아도 기존 앱을 계속 사용할 수 있습니다.</p><div class="mu-version" id="musicUpdateVersion"></div><div class="mu-notes" id="musicUpdateNotes"></div><div class="mu-progress"><span id="musicUpdateProgress"></span></div><p class="mu-status" id="musicUpdateStatus" aria-live="polite"></p><div class="mu-actions"><button type="button" id="musicUpdateLater">나중에</button><button type="button" class="mu-primary" id="musicUpdateAction">지금 업데이트</button></div>';
  document.body.append(dialog);statusNode=dialog.querySelector("#musicUpdateStatus");progressNode=dialog.querySelector("#musicUpdateProgress");actionNode=dialog.querySelector("#musicUpdateAction");
  dialog.querySelector("#musicUpdateLater").addEventListener("click",()=>{dismissedThisSession=true;dialog.close();});
  dialog.addEventListener("cancel",()=>{dismissedThisSession=true;});
  actionNode.addEventListener("click",startOrInstall);
 }
 function showDialog(release,version){
  makeDialog();activeRelease={...release,version};
  dialog.querySelector("#musicUpdateVersion").textContent="현재 버전보다 새로운 v"+version+"이(가) 출시됐어요.";
  dialog.querySelector("#musicUpdateNotes").textContent=String(release.body||"이번 버전의 개선 사항이 포함되어 있습니다.").trim();
  statusNode.textContent="업데이트 파일을 내려받으면 설치 여부를 직접 선택할 수 있어요.";progressNode.style.width="0%";actionNode.textContent="지금 업데이트";actionNode.disabled=false;
  if(!dialog.open)dialog.showModal();
  if(activeDownloadId!==null){actionNode.disabled=true;statusNode.textContent="이전에 시작한 다운로드를 확인하고 있어요…";pollDownload();}
 }
 async function checkForUpdate(){
  const native=plugin();if(!native||dismissedThisSession)return;
  try{
   const app=await native.getAppInfo(),current=String(app.versionName||"194").replace(/^v/i,"");
   const response=await fetch(API,{cache:"no-store",headers:{Accept:"application/vnd.github+json"}});
   if(!response.ok)throw new Error("release lookup failed: "+response.status);
   const release=await response.json();if(release.draft||release.prerelease)return;
   const version=versionFromTag(release.tag_name);if(!version||compareVersions(version,current)<=0)return;
   const asset=(release.assets||[]).find(item=>item.name==="Music-v"+version+".apk");
   if(!asset||!asset.browser_download_url)return;showDialog(release,version);
  }catch(error){console.warn("Music update check unavailable:",error);}
 }
 async function startOrInstall(){
  const native=plugin();if(!native||!activeRelease)return;
  const asset=(activeRelease.assets||[]).find(item=>item.name==="Music-v"+activeRelease.version+".apk");if(!asset)return;
  const digest=String(asset.digest||"").replace(/^sha256:/i,"").toLowerCase();
  if(!/^[a-f0-9]{64}$/.test(digest)){statusNode.textContent="업데이트 파일의 무결성 정보를 확인할 수 없어 설치를 중단했어요.";return;}
  actionNode.disabled=true;
  try{
   if(activeDownloadId===null){
    statusNode.textContent="업데이트 파일을 다운로드하고 있어요…";
    const result=await native.startDownload({url:asset.browser_download_url});activeDownloadId=Number(result.downloadId);
    if(!Number.isFinite(activeDownloadId))throw new Error("다운로드 ID missing");pollDownload();return;
   }
   const result=await native.installUpdate({downloadId:activeDownloadId,sha256:digest});
   if(result.permissionRequired){statusNode.textContent="처음 한 번은 Android 설정에서 이 앱의 업데이트 설치를 허용해야 해요. 허용한 뒤 돌아와 설치를 다시 눌러 주세요.";actionNode.textContent="설치 다시 시도";actionNode.disabled=false;return;}
   statusNode.textContent="Android 설치 화면에서 업데이트를 확인해 주세요.";
  }catch(error){statusNode.textContent="업데이트를 진행하지 못했어요. 기존 앱은 그대로 사용할 수 있습니다.";console.warn("Music update failed:",error);actionNode.disabled=false;}
 }
 function pollDownload(){
  if(pollHandle)clearInterval(pollHandle);
  pollHandle=setInterval(async()=>{
   try{
    const state=await plugin().getDownloadStatus({downloadId:activeDownloadId}),total=Number(state.totalBytes)||0,done=Number(state.bytesDownloaded)||0;
    if(total>0)progressNode.style.width=Math.min(100,done/total*100)+"%";
    if(state.status==="successful"){clearInterval(pollHandle);pollHandle=null;progressNode.style.width="100%";statusNode.textContent="다운로드가 완료됐어요. 설치를 진행할 수 있습니다.";actionNode.textContent="설치 진행";actionNode.disabled=false;}
    else if(state.status==="failed"){clearInterval(pollHandle);pollHandle=null;statusNode.textContent="다운로드에 실패했어요. 네트워크를 확인한 뒤 다시 시도해 주세요.";activeDownloadId=null;actionNode.textContent="다시 다운로드";actionNode.disabled=false;}
    else{statusNode.textContent=total>0?"다운로드 중… "+Math.floor(done/total*100)+"%":"업데이트 파일을 다운로드하고 있어요…";}
   }catch(error){clearInterval(pollHandle);pollHandle=null;statusNode.textContent="다운로드 상태를 확인하지 못했어요.";actionNode.disabled=false;}
  },900);
 }
 document.addEventListener("DOMContentLoaded",()=>{
  if(!plugin())return;checkForUpdate();
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"&&!dialog?.open&&!dismissedThisSession){checkForUpdate();}});
 });
})();