(function(){
 "use strict";
 const OWNER="kanghuijun000", REPO="Music";
 const API="https://api.github.com/repos/"+OWNER+"/"+REPO+"/releases/latest";
 const PLUGIN_NAME="MusicUpdater";
 const EXPECTED_PACKAGE="com.kanghuijun.music.v194";
 const CHECK_INTERVAL=30*60*1000;
 const DEFERRED_UPDATE_KEY="music_update_deferred_version_v1";
 let dismissedThisSession=false, activeDownloadId=null, activeRelease=null, pollHandle=null, dialog=null, lastCheckAt=0, checking=false, checkPromise=null, checkPromiseForce=false, initRetryTimer=null, automaticRetryTimer=null, initAttempts=0, automaticRetryCount=0, initialized=false, pollInFlight=false, pollGeneration=0, restoringAfterResume=false, pendingCompletionNoticeVersion="", pendingUpdateDialog=null;
 let statusNode=null, progressNode=null, actionNode=null, installActionInProgress=false, completionDialog=null, completionNoticeShownVersion="";
 let updaterPlugin=null;
 function plugin(){
  const capacitor=window.Capacitor;
  if(!capacitor)return null;
  if(updaterPlugin)return updaterPlugin;
  // Capacitor 7 does not populate Capacitor.Plugins until registerPlugin() is called.
  if(typeof capacitor.registerPlugin==="function"){
   updaterPlugin=capacitor.registerPlugin(PLUGIN_NAME);
   return updaterPlugin;
  }
  // Compatibility fallback for older Capacitor runtimes.
  return capacitor.Plugins?.[PLUGIN_NAME]||null;
 }
 function withTimeout(value,milliseconds,label){
  let timer;
  return Promise.race([Promise.resolve(value),new Promise((resolve,reject)=>{timer=setTimeout(()=>reject(new Error(String(label||"작업")+" 시간 초과")),milliseconds);})]).finally(()=>clearTimeout(timer));
 }
 function compareVersions(a,b){
  const x=String(a).split(".").map(Number),y=String(b).split(".").map(Number);
  for(let i=0;i<Math.max(x.length,y.length);i++){const p=x[i]||0,q=y[i]||0;if(p!==q)return p<q?-1:1;}
  return 0;
 }
 function versionFromTag(tag){const m=String(tag||"").match(/^v?(\d+(?:\.\d+)*)$/i);return m?m[1]:null;}
 function validDigest(value){return /^[a-f0-9]{64}$/i.test(String(value||"").replace(/^sha256:/i,""));}
 function isInstallVersionActive(installedVersion,install){const installed=String(installedVersion||"").replace(/^v/i,"").trim(),expected=String(install?.version||"").replace(/^v/i,"").trim();return install?.status==="success"&&!!expected&&installed===expected;}
 function localizeReleaseNotes(body,version){
  const source=String(body||"").trim();
  if(!source)return "이번 버전(v"+String(version||"")+")에는 Music의 개선 사항이 포함되어 있습니다.";
  const lines=source.split(/\r?\n/),result=[];
  for(const rawLine of lines){
   const line=rawLine.trim();
   if(!line)continue;
   if(/^#{1,6}\s*what'?s changed\s*$/i.test(line)){result.push("주요 변경 사항");continue;}
   if(/^\*\*full changelog\*\*:/i.test(line)){
    const url=(line.match(/https?:\/\/\S+/i)||[])[0];
    result.push(url?"전체 변경 이력은 여기에서 확인할 수 있어요: "+url:"전체 변경 이력");
    continue;
   }
   if(/complete native updater installation and recovery flow/i.test(line)){
    result.push("• 네이티브 앱의 업데이트 설치 및 복구 과정을 완성했어요.");continue;
   }
   if(/[가-힣]/u.test(line)){
    result.push(line.replace(/\s+by\s+@[^\s]+(?:\s+in\s+https?:\/\/\S+)?/ig,"").replace(/^[-*]\s*/,"• "));
    continue;
   }
   if(/^[-*]\s*/.test(line)){result.push("• 이번 버전에서 관련 기능을 개선했어요.");continue;}
   if(/^https?:\/\//i.test(line)||/^[#>*_\s-]+$/.test(line))continue;
   result.push("이번 버전에는 안정성과 사용성을 높이기 위한 개선 사항이 포함되어 있습니다.");
  }
  return result.length?result.join("\n"):"이번 버전에는 Music의 개선 사항이 포함되어 있습니다.";
 }
 function deferUpdateVersion(version){try{if(version)localStorage.setItem(DEFERRED_UPDATE_KEY,String(version));}catch(storageError){}}
 function isUpdateDeferred(version){try{return String(localStorage.getItem(DEFERRED_UPDATE_KEY)||"")===String(version||"");}catch(storageError){return false;}}
 function clearDeferredUpdate(version){try{if(!version||isUpdateDeferred(version))localStorage.removeItem(DEFERRED_UPDATE_KEY);}catch(storageError){}}
 function savedDownloadMatches(saved,version,sha){
  const id=Number(saved?.downloadId);
  return !!saved?.hasDownload&&Number.isSafeInteger(id)&&id>=0&&String(saved.version||"")===String(version||"")&&String(saved.sha256||"").toLowerCase()===String(sha||"").toLowerCase();
 }
 function savedDownloadRecoveryAction(saved,version,sha){
  if(!savedDownloadMatches(saved,version,sha))return null;
  if(saved.status==="successful")return "install";
  if(saved.status==="failed")return "retry";
  return "resume";
 }
 function releaseAsset(release,version){
  if(!release||release.draft||release.prerelease||versionFromTag(release.tag_name)!==version)return null;
  const asset=(release.assets||[]).find(item=>item.name==="Music-v"+version+".apk");
  if(!asset||!asset.browser_download_url||!validDigest(asset.digest)||!(Number(asset.size)>0))return null;
  return {...asset,sha256:String(asset.digest).replace(/^sha256:/i,"").toLowerCase()};
 }
 function stopPolling(){pollGeneration++;if(pollHandle){clearTimeout(pollHandle);pollHandle=null;}pollInFlight=false;}
 function makeDialog(){
  if(dialog)return;
  const style=document.createElement("style");
  style.textContent="#musicUpdateDialog{width:min(440px,calc(100% - 28px));max-height:min(88dvh,760px);overflow-y:auto;padding:22px;border:1px solid #ffffff24;border-radius:20px;background:#17171d;color:#f7f7f9;box-shadow:0 24px 90px #000b}#musicUpdateDialog::backdrop{background:#030408c9;backdrop-filter:blur(5px)}#musicUpdateDialog .mu-kicker{font-size:10px;letter-spacing:1.5px;color:#ff7189;font-weight:800}#musicUpdateDialog h2{margin:9px 0 7px;font-size:21px}#musicUpdateDialog .mu-copy{margin:0;color:#aaaab5;font-size:12px;line-height:1.7}#musicUpdateDialog .mu-version{margin:17px 0 10px;padding:12px;border:1px solid #ffffff17;border-radius:12px;background:#ffffff06;font-size:12px}#musicUpdateDialog .mu-guide{margin:12px 0;padding:14px;border:1px solid #ffffff18;border-radius:13px;background:#ffffff07}#musicUpdateDialog .mu-guide h3{margin:0 0 9px;font-size:13px;color:#fff}#musicUpdateDialog .mu-guide ol{margin:0;padding-left:19px;color:#d2d2da;font-size:11px;line-height:1.75}#musicUpdateDialog .mu-guide li+li{margin-top:5px}#musicUpdateDialog .mu-guide strong{color:#fff}#musicUpdateDialog .mu-guide-note{margin:9px 0 0;color:#aaaab5;font-size:10px;line-height:1.65}#musicUpdateDialog .mu-notes{max-height:150px;overflow:auto;margin-top:10px;color:#c6c6cf;font-size:11px;line-height:1.65;white-space:pre-wrap;overflow-wrap:anywhere}#musicUpdateDialog .mu-progress{height:7px;margin:16px 0 7px;overflow:hidden;border-radius:8px;background:#ffffff18}#musicUpdateDialog .mu-progress>span{display:block;width:0;height:100%;border-radius:8px;background:#fa2d55;transition:width .2s}#musicUpdateDialog .mu-status{min-height:18px;margin:8px 0;color:#c6c6cf;font-size:11px}#musicUpdateDialog .mu-actions{display:flex;gap:9px;margin-top:18px}#musicUpdateDialog button{min-height:43px;padding:0 14px;border:1px solid #ffffff22;border-radius:11px;background:#ffffff08;color:#eee;font-size:12px;font-weight:750}#musicUpdateDialog button.mu-primary{flex:1;border-color:#fa2d55;background:#fa2d55;color:#fff}#musicUpdateDialog button:disabled{opacity:.45}";
  document.head.append(style);
  dialog=document.createElement("dialog");dialog.id="musicUpdateDialog";
  dialog.innerHTML='<div class="mu-kicker">MUSIC UPDATE</div><h2>새로운 버전이 있어요</h2><p class="mu-copy">업데이트 파일을 내려받고 설치하면 새 버전을 사용할 수 있어요. 아래 안내대로 진행하면 됩니다.</p><div class="mu-version" id="musicUpdateVersion"></div><div class="mu-guide"><h3>업데이트 방법</h3><ol><li><strong>지금 업데이트</strong>를 누르면 APK 파일을 자동으로 다운로드하고 안전한 파일인지 자동 확인합니다.</li><li>다운로드가 끝나면 Android의 <strong>앱 설치 화면</strong>이 열립니다. 여기서 <strong>설치</strong>를 눌러 주세요. 이 화면은 Android가 설치를 위해 보여주는 정상적인 화면입니다.</li><li>설치가 끝나면 <strong>Music 업데이트 완료 알림</strong>을 눌러 Music을 다시 실행하세요. 알림이 보이지 않으면 홈 화면에서 Music을 직접 실행하면 됩니다.</li></ol><p class="mu-guide-note">처음 설치할 때 Android 설정 화면이 나타나면 ‘이 출처 허용’ 또는 ‘이 앱에서 허용’을 켜고 Music으로 돌아와 ‘설치 다시 시도’를 눌러 주세요. 이 권한은 Music에서 받은 업데이트 파일을 설치하기 위한 것입니다.</p><p class="mu-guide-note">설치를 취소하거나 ‘나중에’를 선택해도 현재 Music 앱과 저장된 모음곡·설정은 그대로 유지됩니다.</p></div><div class="mu-notes" id="musicUpdateNotes"></div><div class="mu-progress"><span id="musicUpdateProgress"></span></div><p class="mu-status" id="musicUpdateStatus" aria-live="polite"></p><div class="mu-actions"><button type="button" id="musicUpdateLater">나중에</button><button type="button" class="mu-primary" id="musicUpdateAction">지금 업데이트</button></div><button type="button" id="musicUpdateDiagnostics" style="width:100%;margin-top:9px">업데이트 진단 정보 확인</button>';
  document.body.append(dialog);statusNode=dialog.querySelector("#musicUpdateStatus");progressNode=dialog.querySelector("#musicUpdateProgress");actionNode=dialog.querySelector("#musicUpdateAction");
  dialog.querySelector("#musicUpdateLater").addEventListener("click",()=>{dismissedThisSession=true;deferUpdateVersion(activeRelease?.version);stopPolling();dialog.close();});
  dialog.addEventListener("cancel",()=>{dismissedThisSession=true;deferUpdateVersion(activeRelease?.version);stopPolling();});
  dialog.addEventListener("close",()=>{if(pendingCompletionNoticeVersion)setTimeout(flushPendingCompletionNotice,0);});
  actionNode.addEventListener("click",startOrInstall);
  dialog.querySelector("#musicUpdateDiagnostics").addEventListener("click",async()=>{
   const button=dialog.querySelector("#musicUpdateDiagnostics");button.disabled=true;
   try{
    const native=plugin(),info=await native.getAppInfo(),d=await native.getUpdateDiagnostics();
    let statusProbe="not_run";
    try{
     const probe=await native.getDownloadStatus({downloadId:Number(d.savedDownloadId)});
     statusProbe=JSON.stringify(probe);
    }catch(probeError){statusProbe="ERROR: "+String(probeError?.message||probeError);}
    const report=[
     "Music updater diagnostics",
     "app="+info.versionName+" (versionCode="+info.versionCode+", "+info.packageName+")",
     "getDownloadStatusCall="+statusProbe,
     "savedDownloadId="+d.savedDownloadId,
     "savedVersion="+d.savedVersion,
     "savedSha256Prefix="+d.savedSha256Prefix,
     "downloadManager="+d.downloadManager,
     "downloadManagerError="+(d.downloadManagerError||"none"),
     "downloadStatus="+d.downloadStatus,
     "downloadReason="+d.downloadReason,
     "downloadBytes="+d.bytesDownloaded+"/"+d.totalBytes,
     "apkExists="+d.apkExists,
     "apkBytes="+d.apkBytes,
     "apkSha256Prefix="+d.apkSha256Prefix,
     "apkSha256Matches="+d.apkSha256Matches,
     "installPermission="+d.installPermission,
     "notificationPermission="+d.notificationPermission,
     "notificationsEnabled="+d.notificationsEnabled,
     "notificationChannelImportance="+(d.notificationChannelImportance??"not_available"),
     "installStatus="+(d.installStatus||"none"),
     "installSessionId="+(d.installSessionId??"none"),
     "installVersion="+(d.installVersion||"none"),
     "installSha256Prefix="+(d.installSha256Prefix||"none"),
     "installMessage="+(d.installMessage||"none"),
     "diagnosticError="+(d.diagnosticError||"none")
    ].join("\n");
    const notes=dialog.querySelector("#musicUpdateNotes");notes.textContent=report;
    try{await navigator.clipboard.writeText(report);statusNode.textContent="진단 정보가 클립보드에 복사됐어요. 이 내용을 보내 주세요.";}
    catch(copyError){statusNode.textContent="진단 정보가 표시됐어요. 내용을 길게 눌러 복사해 보내 주세요.";}
   }catch(error){statusNode.textContent="진단 정보를 가져오지 못했어요: "+String(error?.message||error);}
   finally{button.disabled=false;}
  });
 }
 function flushPendingCompletionNotice(){
  if(!pendingCompletionNoticeVersion||dialog?.open||completionDialog?.open)return;
  const version=pendingCompletionNoticeVersion;pendingCompletionNoticeVersion="";
  showInstallCompleteNotice(version);
 }
 function showInstallCompleteNotice(version){
  const normalized=String(version||"").replace(/^v/i,"");
  if(!normalized||completionNoticeShownVersion===normalized||completionDialog?.open)return;
  if(dialog?.open){pendingCompletionNoticeVersion=normalized;return;}
  const key="music_update_complete_notice_seen_"+normalized;
  try{if(localStorage.getItem(key)==="1")return;}catch(storageError){}
  completionNoticeShownVersion=normalized;
  const style=document.createElement("style");
  style.textContent="#musicUpdateCompleteDialog{width:min(420px,calc(100% - 32px));padding:24px;border:1px solid #ffffff24;border-radius:20px;background:#17171d;color:#f7f7f9;box-shadow:0 24px 90px #000b}#musicUpdateCompleteDialog::backdrop{background:#030408c9;backdrop-filter:blur(5px)}#musicUpdateCompleteDialog .mu-complete-kicker{font-size:10px;letter-spacing:1.5px;color:#ff7189;font-weight:800}#musicUpdateCompleteDialog h2{margin:10px 0 8px;font-size:21px}#musicUpdateCompleteDialog p{margin:0;color:#c6c6cf;font-size:13px;line-height:1.75}#musicUpdateCompleteDialog .mu-complete-version{margin:16px 0;padding:12px;border:1px solid #ffffff17;border-radius:12px;background:#ffffff06;font-size:13px}#musicUpdateCompleteDialog button{width:100%;min-height:44px;margin-top:10px;border:0;border-radius:11px;background:#fa2d55;color:#fff;font-size:13px;font-weight:800}";
  document.head.append(style);
  completionDialog=document.createElement("dialog");
  completionDialog.id="musicUpdateCompleteDialog";
  completionDialog.innerHTML='<div class="mu-complete-kicker">MUSIC UPDATE</div><h2>업데이트가 완료됐어요</h2><p>새 버전 설치가 확인됐습니다. 아래 알림을 눌러 Music을 다시 실행했거나, 홈 화면에서 직접 실행했다면 이제 새 버전을 사용할 수 있어요.</p><div class="mu-complete-version">현재 실행 버전 <strong>v'+normalized+'</strong></div><button type="button" id="musicUpdateCompleteConfirm">확인</button>';
  document.body.append(completionDialog);
  completionDialog.querySelector("#musicUpdateCompleteConfirm").addEventListener("click",()=>{
   try{localStorage.setItem(key,"1");}catch(storageError){}
   completionDialog.close();
  });
  completionDialog.addEventListener("close",()=>{
   completionDialog.remove();completionDialog=null;
   if(pendingUpdateDialog){
    const pending=pendingUpdateDialog;pendingUpdateDialog=null;pendingCompletionNoticeVersion="";
    setTimeout(()=>showDialog(pending.release,pending.version,pending.asset),0);
   }else if(pendingCompletionNoticeVersion){
    setTimeout(flushPendingCompletionNotice,0);
   }
  });
  completionDialog.showModal();
 }
 function showDialog(release,version,asset){
  makeDialog();activeRelease={release,version,asset};
  if(completionDialog?.open){pendingUpdateDialog={release,version,asset};return;}
  dialog.querySelector("#musicUpdateVersion").textContent="현재 버전보다 새로운 v"+version+"이(가) 출시됐어요.";
  dialog.querySelector("#musicUpdateNotes").textContent=localizeReleaseNotes(release.body,version);
  statusNode.textContent="‘지금 업데이트’를 누르면 다운로드가 시작됩니다. 완료 후 Android 설치 화면에서 ‘설치’를 눌러 주세요.";
  progressNode.style.width="0%";actionNode.textContent="지금 업데이트";actionNode.disabled=false;
  if(!dialog.open)dialog.showModal();
 }
 function checkForUpdate(force){
  if(checkPromise){
   // A manual request must not inherit a non-forced startup result. Queue a forced
   // check after the startup request settles instead of silently treating it as manual.
   if(force&&!checkPromiseForce)return checkPromise.then(()=>checkForUpdate(true));
   return checkPromise;
  }
  checkPromiseForce=!!force;
  const pending=performUpdateCheck(force).then(result=>{if(result==="unavailable")lastCheckAt=0;return result;});
  const shared=pending.finally(()=>{if(checkPromise===shared){checkPromise=null;checkPromiseForce=false;}});
  checkPromise=shared;
  return shared;
 }
 async function performUpdateCheck(force){
  const native=plugin(),now=Date.now();
  if(!native||(!force&&dismissedThisSession)||(!force&&now-lastCheckAt<CHECK_INTERVAL))return "checking";
  checking=true;lastCheckAt=now;
  try{
   const app=await withTimeout(native.getAppInfo(),10000,"네이티브 앱 정보 확인");
   if(app.packageName!==EXPECTED_PACKAGE)throw new Error("앱 패키지가 예상과 다릅니다.");
   const current=String(app.versionName||"194").replace(/^v/i,"");
   const install=await withTimeout(native.getInstallStatus(),10000,"설치 상태 확인");
   // Android keeps the last PackageInstaller result in SharedPreferences across launches.
   // A confirmed success is informational only: it must never short-circuit release lookup.
   if(isInstallVersionActive(current,install))pendingCompletionNoticeVersion=completionDialog?.open?"":String(install.version||"");
   if(install.status==="success"&&install.version&&compareVersions(current,install.version)<0){
    console.warn("Music updater: stale Android success state does not match the installed app version; continuing release lookup.");
   }
   if(install.status==="permission_required"){
    const savedPermission=await withTimeout(native.getSavedDownload(),10000,"저장된 업데이트 확인");
    const permissionVersion=install.version||savedPermission.version||"";
    const permissionSha=install.sha256||savedPermission.sha256||"";
    const savedMatchesPermission=!!savedPermission?.hasDownload
     &&String(savedPermission.version||"")===String(permissionVersion)
     &&String(savedPermission.sha256||"").toLowerCase()===String(permissionSha).toLowerCase();
    if(savedMatchesPermission&&permissionVersion&&validDigest(permissionSha)){
     activeDownloadId=Number(savedPermission.downloadId);
     const permissionRelease={body:"Android 설치 권한을 확인한 뒤 업데이트 설치를 다시 진행해야 합니다."};
     const permissionAsset={sha256:permissionSha,browser_download_url:savedPermission.url||null};
     showDialog(permissionRelease,permissionVersion,permissionAsset);
     statusNode.textContent="Android의 Music 설치 권한을 확인한 뒤 ‘설치 다시 시도’를 눌러 주세요.";
     actionNode.textContent="설치 다시 시도";actionNode.disabled=false;return "permission_required";
    }
   }
   if(install.status==="pending_user_action"||install.status==="committing"){
    const savedPending=await withTimeout(native.getSavedDownload(),10000,"대기 중인 업데이트 확인");
    const pendingVersion=install.version||savedPending.version||"";
    const pendingSha=install.sha256||savedPending.sha256||"";
    if(pendingVersion&&validDigest(pendingSha)){
     const savedMatchesPending=!!savedPending?.hasDownload
      &&String(savedPending.version||"")===String(pendingVersion)
      &&String(savedPending.sha256||"").toLowerCase()===String(pendingSha).toLowerCase();
     activeDownloadId=savedMatchesPending?Number(savedPending.downloadId):null;
     const pendingRelease={body:"이전 업데이트의 설치 확인이 아직 완료되지 않았습니다."};
     const pendingAsset={sha256:pendingSha,browser_download_url:savedMatchesPending?(savedPending.url||null):null};
     showDialog(pendingRelease,pendingVersion,pendingAsset);
     if(install.status==="committing"){
      await waitForInstallerStatus(native,install.sessionId);
     }else{
      let launched=!!install.confirmationLaunched;
      if(!launched){
       try{const opened=await native.launchPendingInstallConfirmation();launched=!!opened?.launched;}
       catch(error){console.warn("Music pending installer handoff failed:",error);}
      }
      statusNode.textContent=launched
       ?"Android 설치 확인 화면이 열렸습니다. 설치를 진행하거나 취소한 뒤 Music으로 돌아오세요."
       :"설치 화면을 자동으로 열지 못했습니다. 아래 버튼으로 다시 시도하거나, 알림이 보이면 눌러 주세요.";
      actionNode.textContent="설치 화면 다시 열기";actionNode.disabled=false;
     }
     return "pending_install";
    }
   }
   const saved=await withTimeout(native.getSavedDownload(),10000,"저장된 다운로드 확인");
   if(saved?.hasDownload&&saved.version&&compareVersions(current,saved.version)>=0){
    await withTimeout(native.clearDownload({downloadId:saved.downloadId}),10000,"이전 다운로드 정리");activeDownloadId=null;
   }
   const response=await withTimeout(fetch(API,{cache:"no-store",headers:{Accept:"application/vnd.github+json"}}),15000,"GitHub 업데이트 조회");
   if(!response.ok)throw new Error("release lookup failed: "+response.status);
   const release=await withTimeout(response.json(),10000,"GitHub 응답 해석");
   const version=versionFromTag(release.tag_name);
   if(!version){flushPendingCompletionNotice();return "unavailable";}
   if(compareVersions(version,current)<=0){flushPendingCompletionNotice();return "latest";}
   if(!force&&isUpdateDeferred(version)){flushPendingCompletionNotice();return "deferred";}
   const asset=releaseAsset(release,version);if(!asset){flushPendingCompletionNotice();return "unavailable";}
   if(saved?.hasDownload&&saved.version===version&&String(saved.sha256||"").toLowerCase()===asset.sha256){
    activeDownloadId=Number(saved.downloadId);
   }else if(saved?.hasDownload){
    await withTimeout(native.clearDownload({downloadId:saved.downloadId}),10000,"기존 다운로드 교체");activeDownloadId=null;
   }
   clearDeferredUpdate(version);
   showDialog(release,version,asset);
   if(activeDownloadId!==null)await resumeDownload();
   return "update_available";
  }catch(error){lastCheckAt=0;console.warn("Music update check unavailable:",error);flushPendingCompletionNotice();return "unavailable";}
  finally{checking=false;}
 }
 async function manualCheckForUpdates(){
  dismissedThisSession=false;lastCheckAt=0;
  clearTimeout(automaticRetryTimer);automaticRetryTimer=null;automaticRetryCount=0;

  let result;
  try{
   result=await checkForUpdate(true);
   if(result==="deferred"||result==="checking")result=await checkForUpdate(true);
  }catch(error){
   console.warn("Music manual update check failed:",error);
   window.alert("업데이트 정보를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.");
   return "unavailable";
  }
  clearTimeout(automaticRetryTimer);automaticRetryTimer=null;automaticRetryCount=0;
  if(result==="latest")window.alert("현재 Music은 최신 버전입니다.");
  else if(result==="unavailable"||result==="checking")window.alert("업데이트 정보를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.");
  return result;
 }
 async function waitForInstallerStatus(native,sessionId){
  for(let attempt=0;attempt<30;attempt++){
   const state=await native.getInstallStatus();
   if(Number(state.sessionId)===Number(sessionId)){
    if(state.status==="pending_user_action"){
     try{
      const opened=await native.launchPendingInstallConfirmation();
      statusNode.textContent=opened?.launched
       ?"Android 설치 확인 화면을 열었습니다. 화면에서 설치를 진행해 주세요. 취소하면 기존 Music은 유지됩니다."
       :"설치 화면을 자동으로 열지 못했습니다. Music 화면에서 다시 시도하거나, 알림이 보이면 눌러 주세요.";
     }catch(error){
      statusNode.textContent="설치 확인 요청은 도착했지만 화면을 열지 못했습니다. Music이 화면에 표시된 상태에서 다시 시도하거나, 알림이 보이면 눌러 주세요.";
     }
     actionNode.textContent="설치 화면 다시 열기";actionNode.disabled=false;return "pending";
    }
    if(state.status==="success"){
     statusNode.textContent="Android에서 설치 완료를 확인했습니다. Music을 다시 실행하면 실제 설치 버전을 확인한 뒤 완료 안내를 표시합니다.";
     actionNode.textContent="설치 완료";actionNode.disabled=true;return "success";
    }
    if(state.status==="failure"){
     statusNode.textContent="Android 설치가 완료되지 않았습니다. 기존 앱은 유지됩니다. 아래 버튼으로 다시 시도할 수 있습니다.";
     actionNode.textContent="설치 다시 시도";actionNode.disabled=false;return "failure";
    }
    if(state.status==="pending_user_action_missing_intent"){
     statusNode.textContent="Android가 설치 확인 요청을 보냈지만 확인 화면 정보를 전달하지 않았습니다. 다시 시도해 주세요.";
     actionNode.textContent="설치 다시 시도";actionNode.disabled=false;return "failure";
    }
   }
   await new Promise(resolve=>setTimeout(resolve,400));
  }
  statusNode.textContent="설치 요청은 전달됐지만 Android의 확인 응답을 아직 받지 못했습니다. 잠시 후 상태를 다시 확인해 주세요.";
  actionNode.textContent="설치 상태 다시 확인";actionNode.disabled=false;return "timeout";
 }
 async function startOrInstall(){
  const native=plugin();if(!native||!activeRelease||actionNode.disabled||installActionInProgress)return;
  installActionInProgress=true;
  actionNode.disabled=true;
  try{
   const priorInstall=await native.getInstallStatus();
   if(priorInstall.status==="pending_user_action"){
    const opened=await native.launchPendingInstallConfirmation();
    statusNode.textContent=opened?.launched
     ?"Android 설치 확인 화면을 다시 열었습니다. 화면에서 설치를 진행해 주세요."
     :"설치 확인 화면을 열지 못했습니다. Music 화면에서 다시 시도해 주세요.";
    actionNode.textContent="설치 화면 다시 열기";actionNode.disabled=false;return;
   }
   if(priorInstall.status==="committing"){
    await waitForInstallerStatus(native,priorInstall.sessionId);return;
   }
   // A stale success result must not block a newer release.
   if(priorInstall.status==="success"
      &&priorInstall.version===activeRelease.version
      &&String(priorInstall.sha256||"").toLowerCase()===String(activeRelease.asset.sha256||"").toLowerCase()){
    const installed=await native.getAppInfo();
    if(isInstallVersionActive(installed.versionName,priorInstall)){
     statusNode.textContent="Android에서 설치 완료를 확인했습니다. 새 버전으로 다시 실행해 주세요.";
     actionNode.textContent="설치 완료";actionNode.disabled=true;return;
    }
    statusNode.textContent="설치 성공 응답은 받았지만 현재 앱 버전이 아직 일치하지 않습니다. Music을 다시 실행한 뒤 버전을 다시 확인해 주세요.";
    actionNode.textContent="버전 다시 확인";actionNode.disabled=false;return;
   }
   if(activeDownloadId===null){
    if(!activeRelease.asset.browser_download_url){
     statusNode.textContent="저장된 설치 파일이 없습니다. 최신 업데이트 정보를 다시 확인합니다…";
     actionNode.disabled=true;activeRelease=null;
     await checkForUpdate(true);return;
    }
    statusNode.textContent="업데이트 파일을 다운로드하고 있어요…";
    const result=await native.startDownload({url:activeRelease.asset.browser_download_url,version:activeRelease.version,sha256:activeRelease.asset.sha256});
    activeDownloadId=Number(result.downloadId);
    if(!Number.isSafeInteger(activeDownloadId)||activeDownloadId<0)throw new Error("다운로드 ID가 올바르지 않습니다.");
    await resumeDownload();return;
   }
   // Notifications are optional, but permission enables the background confirmation handoff.
   // If denied, the foreground Music activity still opens the installer when available.
   let notificationGranted=false;
   try{
    const permission=await native.requestNotificationPermission();
    notificationGranted=!!permission?.granted;
   }catch(permissionError){console.warn("Music update notification permission unavailable:",permissionError);}
   statusNode.textContent=notificationGranted
    ?"다운로드 파일의 무결성을 확인하고 Android 설치 화면을 여는 중이에요…"
    :"알림 없이도 설치할 수 있습니다. Music이 화면에 표시된 상태에서 설치 확인 화면을 엽니다…";
   // The native installer checks the saved ID and exact release SHA-256 itself.
   // Do not block that authoritative file check on DownloadManager's status row.
   const result=await native.installUpdate({downloadId:activeDownloadId,sha256:activeRelease.asset.sha256});
   if(result.permissionRequired){statusNode.textContent="Android 설정 화면이 열렸습니다. ‘이 출처 허용’ 또는 ‘이 앱에서 허용’을 켠 뒤 Music으로 돌아와 ‘설치 다시 시도’를 눌러 주세요.";actionNode.textContent="설치 다시 시도";actionNode.disabled=false;return;}
   await waitForInstallerStatus(native,result.installerSessionId);
  }catch(error){
   console.warn("Music update failed:",error);
   try{
    const saved=await native.getSavedDownload();
    if(saved?.hasDownload
       &&String(saved.version||"")===String(activeRelease?.version||"")
       &&String(saved.sha256||"").toLowerCase()===String(activeRelease?.asset?.sha256||"").toLowerCase()){
     activeDownloadId=Number(saved.downloadId);
    }else{
     activeDownloadId=null;
    }
   }catch(recoveryError){console.warn("Music failed-install download reconciliation failed:",recoveryError);}
   if(activeDownloadId===null){
    progressNode.style.width="0%";
    statusNode.textContent="업데이트 파일을 다시 받아야 합니다. 기존 Music과 저장된 데이터는 유지됩니다.";
    actionNode.textContent="다시 다운로드";
   }else{
    statusNode.textContent="업데이트를 진행하지 못했어요. 기존 앱은 그대로 사용할 수 있습니다. 다시 시도해 주세요.";
   }
   actionNode.disabled=false;
  }finally{
   installActionInProgress=false;
  }
 }
 async function resumeDownload(recoveryAttempt=false){
  stopPolling();
  const generation=pollGeneration;
  const native=plugin();
  if(!native||activeDownloadId===null||!Number.isSafeInteger(activeDownloadId)){
   statusNode.textContent="다운로드 정보를 확인할 수 없어요. 다시 다운로드해 주세요.";
   actionNode.textContent="다시 다운로드";actionNode.disabled=false;activeDownloadId=null;return;
  }
  let missingCount=0,delay=1000;
  const schedule=()=>{
   if(generation!==pollGeneration||!dialog?.open)return;
   pollHandle=setTimeout(poll,delay);
  };
  const poll=async()=>{
   if(generation!==pollGeneration||pollInFlight)return;
   pollInFlight=true;
   try{
    const current=await native.getDownloadStatus({downloadId:activeDownloadId});
    if(generation!==pollGeneration)return;
    if(current.notFound){
     missingCount++;
     if(missingCount>=12){
      stopPolling();
      statusNode.textContent="다운로드 관리자 기록을 찾지 못했어요. 저장된 APK 파일을 직접 검증해 설치를 시도할 수 있습니다.";
      actionNode.textContent="파일 검증 후 설치";actionNode.disabled=false;return;
     }
     statusNode.textContent="Android 다운로드 관리자 등록을 확인하고 있어요… ("+missingCount+"/12)";
     delay=Math.min(3000,1000+missingCount*150);return schedule();
    }
    missingCount=0;delay=1000;
    const total=Number(current.totalBytes)||0,done=Number(current.bytesDownloaded)||0;
    if(total>0)progressNode.style.width=Math.min(100,done/total*100)+"%";
    if(current.status==="successful"){
     stopPolling();progressNode.style.width="100%";
     statusNode.textContent="다운로드와 파일 확인이 완료됐어요. 아래 버튼을 누른 뒤 Android 설치 화면에서 ‘설치’를 눌러 주세요.";
     actionNode.textContent="설치 화면 열기";actionNode.disabled=false;return;
    }
    if(current.status==="failed"){
     stopPolling();
     await native.clearDownload({downloadId:activeDownloadId});
     activeDownloadId=null;
     statusNode.textContent="다운로드에 실패했어요. 다시 다운로드할 수 있습니다.";
     actionNode.textContent="다시 다운로드";actionNode.disabled=false;return;
    }
    statusNode.textContent=total>0?"다운로드 중… "+Math.floor(done/total*100)+"%":"업데이트 파일을 다운로드하고 있어요…";
    schedule();
   }catch(error){
    if(generation!==pollGeneration)return;
    missingCount++;
    console.warn("Music download polling retry:",error);
    if(missingCount>=12){
     stopPolling();
     statusNode.textContent="다운로드 상태 조회에 실패했어요. 저장된 APK 파일을 직접 검증해 설치를 시도할 수 있습니다.";
     actionNode.textContent="파일 검증 후 설치";actionNode.disabled=false;return;
    }
    statusNode.textContent="다운로드 상태를 다시 확인하고 있어요… ("+missingCount+"/12)";
    delay=Math.min(3000,1000+missingCount*150);schedule();
   }finally{pollInFlight=false;}
  };
  try{
   const state=await native.getDownloadStatus({downloadId:activeDownloadId});
   if(state.status==="successful"){
    progressNode.style.width="100%";statusNode.textContent="다운로드가 완료됐어요. 설치를 진행할 수 있습니다.";
    actionNode.textContent="설치 진행";actionNode.disabled=false;return;
   }
   if(state.status==="failed"){
    await native.clearDownload({downloadId:activeDownloadId});activeDownloadId=null;
    statusNode.textContent="다운로드에 실패했어요. 다시 다운로드할 수 있습니다.";
    actionNode.textContent="다시 다운로드";actionNode.disabled=false;return;
   }
   actionNode.disabled=true;
   statusNode.textContent=state.notFound?"Android 다운로드 관리자 등록을 확인하고 있어요…":"다운로드 중…";
   schedule();
  }catch(error){
   console.warn("Music download resume failed:",error);
   if(!recoveryAttempt&&activeRelease){
    try{
     const saved=await native.getSavedDownload();
     const recoveryAction=savedDownloadRecoveryAction(saved,activeRelease.version,activeRelease.asset.sha256);
     if(recoveryAction){
      activeDownloadId=Number(saved.downloadId);
      if(recoveryAction==="install"){
       stopPolling();
       progressNode.style.width="100%";
       statusNode.textContent="저장된 업데이트 파일의 SHA-256 검증이 확인됐어요. 설치를 진행할 수 있습니다.";
       actionNode.textContent="설치 진행";actionNode.disabled=false;
       return;
      }
      if(recoveryAction==="retry"){
       await native.clearDownload({downloadId:activeDownloadId});
       activeDownloadId=null;
       statusNode.textContent="저장된 다운로드가 실패한 상태예요. 다시 다운로드할 수 있습니다.";
       actionNode.textContent="다시 다운로드";actionNode.disabled=false;
       return;
      }
      statusNode.textContent="저장된 다운로드 정보를 복구하고 있어요…";
      return resumeDownload(true);
     }
    }catch(recoveryError){console.warn("Music saved download recovery failed:",recoveryError);}
   }
   statusNode.textContent="다운로드 상태를 확인하지 못했어요. 저장된 APK 파일을 직접 검증해 설치를 시도할 수 있습니다.";
   actionNode.textContent="파일 검증 후 설치";actionNode.disabled=false;
  }
 }
 async function restoreAfterExternalInstaller(){
  if(restoringAfterResume||!dialog?.open||!activeRelease)return;
  restoringAfterResume=true;
  try{
   const native=plugin();
   if(!native)return;
   const install=await native.getInstallStatus();
   if(install.status==="pending_user_action"){
    stopPolling();progressNode.style.width="100%";
    let launched=!!install.confirmationLaunched;
    if(!launched){
     try{const result=await native.launchPendingInstallConfirmation();launched=!!result?.launched;}
     catch(error){console.warn("Music installer foreground handoff failed:",error);}
    }
    statusNode.textContent=launched
     ?"Android 설치 화면에서 돌아왔습니다. 설치를 취소했다면 아래 버튼으로 다시 열 수 있습니다."
     :"Android 설치 확인 알림을 확인하거나 아래 버튼을 눌러 진행해 주세요.";
    actionNode.textContent="설치 화면 다시 열기";actionNode.disabled=false;return;
   }
   if(install.status==="permission_required"
      &&install.version===activeRelease.version
      &&String(install.sha256||"").toLowerCase()===String(activeRelease.asset.sha256||"").toLowerCase()){
    statusNode.textContent="Android 설정에서 Music의 ‘이 출처 허용’을 켠 뒤 돌아와 ‘설치 다시 시도’를 눌러 주세요.";
    actionNode.textContent="설치 다시 시도";actionNode.disabled=false;return;
   }
   if(install.status==="committing"){
    statusNode.textContent="Android가 설치 요청을 처리하고 있습니다. 결과를 기다리거나 아래 버튼으로 다시 확인할 수 있습니다.";
    actionNode.textContent="설치 상태 확인";actionNode.disabled=false;return;
   }
   if(install.status==="pending_user_action_missing_intent"){
    statusNode.textContent="Android에서 설치 확인 요청을 받았지만 확인 화면 정보를 가져오지 못했습니다. 다시 시도할 수 있습니다.";
    actionNode.textContent="설치 다시 시도";actionNode.disabled=false;return;
   }
   if(install.status==="failure"
      &&install.version===activeRelease.version
      &&String(install.sha256||"").toLowerCase()===String(activeRelease.asset.sha256||"").toLowerCase()){
    stopPolling();statusNode.textContent="Android 설치가 완료되지 않았습니다. 기존 앱은 유지됩니다. 다시 시도할 수 있습니다.";
    actionNode.textContent="설치 다시 시도";actionNode.disabled=false;return;
   }
   if(install.status==="success"
      &&install.version===activeRelease.version
      &&String(install.sha256||"").toLowerCase()===String(activeRelease.asset.sha256||"").toLowerCase()){
    const app=await native.getAppInfo();
    if(compareVersions(app.versionName,activeRelease.version)>=0){
     stopPolling();statusNode.textContent="Android에서 설치 완료를 확인했습니다. 새 버전으로 다시 실행해 주세요.";
     actionNode.textContent="설치 완료";actionNode.disabled=true;showInstallCompleteNotice(activeRelease.version);return;
    }
   }
   const saved=await native.getSavedDownload();
   const recovery=savedDownloadRecoveryAction(saved,activeRelease.version,activeRelease.asset.sha256);
   if(recovery==="install"){
    activeDownloadId=Number(saved.downloadId);
    stopPolling();progressNode.style.width="100%";
    statusNode.textContent="Android 설치 화면에서 돌아왔어요. 설치를 취소했다면 아래 버튼을 눌러 설치 화면을 다시 열 수 있습니다.";
    actionNode.textContent="설치 화면 다시 열기";actionNode.disabled=false;return;
   }
   if(recovery==="resume"){
    activeDownloadId=Number(saved.downloadId);
    await resumeDownload();return;
   }
   if(recovery==="retry"){
    await native.clearDownload({downloadId:Number(saved.downloadId)});
    activeDownloadId=null;progressNode.style.width="0%";
    statusNode.textContent="저장된 다운로드가 실패했어요. 다시 다운로드할 수 있습니다.";
    actionNode.textContent="다시 다운로드";actionNode.disabled=false;return;
   }
   if(!saved?.hasDownload){
    activeDownloadId=null;progressNode.style.width="0%";
    statusNode.textContent="저장된 업데이트 파일을 찾지 못했어요. 다시 다운로드할 수 있습니다.";
    actionNode.textContent="다시 다운로드";actionNode.disabled=false;
   }
  }catch(error){
   console.warn("Music updater resume reconciliation failed:",error);
   statusNode.textContent="앱으로 돌아온 뒤 업데이트 상태를 다시 확인하지 못했어요. 버튼을 눌러 재시도할 수 있습니다.";
   actionNode.disabled=false;
  }finally{restoringAfterResume=false;}
 }
 async function handleAppResume(){
  if(dialog?.open){restoreAfterExternalInstaller();return;}
  const native=plugin();
  if(native){
   try{
    const install=await native.getInstallStatus();
    if(install.status==="pending_user_action"||install.status==="committing"||install.status==="permission_required"){
     // An unfinished installer session must remain recoverable even if the user
     // previously dismissed the update dialog in this app session.
     dismissedThisSession=false;
     await checkForUpdate(true);return;
    }
   }catch(error){console.warn("Music pending installer check failed:",error);}
  }
  if(!dismissedThisSession)checkForUpdate(false);
 }
 function scheduleAutomaticRetry(){
  if(automaticRetryCount>=3||automaticRetryTimer)return;
  automaticRetryCount++;
  automaticRetryTimer=setTimeout(async()=>{
   automaticRetryTimer=null;
   try{
    const result=await checkForUpdate(false);
    if(result==="unavailable")scheduleAutomaticRetry();
    else automaticRetryCount=0;
   }catch(error){console.warn("Music automatic update retry failed:",error);scheduleAutomaticRetry();}
  },5000*automaticRetryCount);
 }
 function startAutomaticCheck(){
  checkForUpdate(false).then(result=>{
   if(result==="unavailable")scheduleAutomaticRetry();
   else automaticRetryCount=0;
  }).catch(error=>{console.warn("Music automatic update startup check failed:",error);scheduleAutomaticRetry();});
 }
 function init(){
  if(initialized)return;
  let native=null;
  try{native=plugin();}catch(error){console.warn("Music updater plugin initialization failed:",error);}
  if(!native){
   if(initAttempts<40){initAttempts++;clearTimeout(initRetryTimer);initRetryTimer=setTimeout(init,250);}
   else console.warn("Music updater: native plugin was not ready after startup retries.");
   return;
  }
  initialized=true;clearTimeout(initRetryTimer);
  const manualButton=document.getElementById("manualUpdateCheckButton");
  if(manualButton)manualButton.style.display="";
  window.MusicUpdater={checkForUpdates:manualCheckForUpdates};
  manualButton?.addEventListener("click",()=>{if(dialog?.open)dialog.close();const settings=document.getElementById("settingsDialog");if(settings?.open)settings.close();manualCheckForUpdates();});
  startAutomaticCheck();
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")handleAppResume();});
  const appPlugin=window.Capacitor?.Plugins?.App;
  if(appPlugin?.addListener)appPlugin.addListener("appStateChange",state=>{if(state?.isActive)handleAppResume();});
 }
 if(typeof document!=="undefined")document.addEventListener("DOMContentLoaded",init);
 if(typeof module!=="undefined"&&module.exports)module.exports={compareVersions,versionFromTag,validDigest,releaseAsset,savedDownloadMatches,savedDownloadRecoveryAction,isInstallVersionActive,localizeReleaseNotes,isUpdateDeferred};
})();