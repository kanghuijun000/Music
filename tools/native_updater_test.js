"use strict";
const assert = require("node:assert/strict");
const { compareVersions, versionFromTag, validDigest, releaseAsset, savedDownloadMatches, savedDownloadRecoveryAction, isInstallVersionActive, localizeReleaseNotes } = require("../native-updater.js");

assert.equal(compareVersions("194.1", "194"), 1);
assert.equal(compareVersions("194.10", "194.2"), 1);
assert.equal(compareVersions("195", "194.99"), 1);
assert.equal(compareVersions("194.1", "194.1.0"), 0);
assert.equal(compareVersions("194", "194.1"), -1);

assert.equal(isInstallVersionActive("194.9", {status:"success",version:"194.9"}), true);
assert.equal(isInstallVersionActive("194.8", {status:"success",version:"194.9"}), false);
assert.equal(isInstallVersionActive("194.9", {status:"failure",version:"194.9"}), false);
assert.equal(isInstallVersionActive("194.10", {status:"success",version:"194.9"}), false);
assert.equal(isInstallVersionActive("194.09", {status:"success",version:"194.9"}), false, "installed version must match exactly, not merely compare numerically");
const koreanNotes = localizeReleaseNotes("## What's Changed\n* Complete native updater installation and recovery flow by @kanghuijun000 in https://github.com/kanghuijun000/Music/pull/70\n\n**Full Changelog**: https://github.com/kanghuijun000/Music/compare/v194.6...v194.9", "194.9");
assert.match(koreanNotes, /주요 변경 사항/);
assert.match(koreanNotes, /네이티브 앱의 업데이트 설치 및 복구 과정을 완성/);
assert.match(koreanNotes, /전체 변경 이력은 여기에서 확인/);
assert.doesNotMatch(koreanNotes, /What's Changed|Complete native updater|Full Changelog/);
assert.match(localizeReleaseNotes("한국어로 작성된 변경 사항", "194.10"), /한국어로 작성된 변경 사항/);
assert.match(localizeReleaseNotes("* Improve native updater reliability", "194.10"), /관련 기능을 개선/);

assert.equal(versionFromTag("v194.1"), "194.1");
assert.equal(versionFromTag("195"), "195");
assert.equal(versionFromTag("v194.1-beta"), null);
assert.equal(versionFromTag("latest"), null);

const digest = "a".repeat(64);
assert.equal(validDigest(digest), true);
assert.equal(validDigest("sha256:" + digest), true);
assert.equal(validDigest("a".repeat(63)), false);
assert.equal(validDigest("z".repeat(64)), false);

const validRelease = {
  tag_name: "v194.1",
  draft: false,
  prerelease: false,
  assets: [{
    name: "Music-v194.1.apk",
    browser_download_url: "https://github.com/kanghuijun000/Music/releases/download/v194.1/Music-v194.1.apk",
    digest: "sha256:" + digest,
    size: 123456
  }]
};
assert.equal(releaseAsset(validRelease, "194.1").sha256, digest);
assert.equal(releaseAsset({ ...validRelease, prerelease: true }, "194.1"), null);
assert.equal(releaseAsset({ ...validRelease, draft: true }, "194.1"), null);
assert.equal(releaseAsset({ ...validRelease, tag_name: "v194.2" }, "194.1"), null);
assert.equal(releaseAsset({ ...validRelease, assets: [{ ...validRelease.assets[0], digest: null }] }, "194.1"), null);
assert.equal(releaseAsset({ ...validRelease, assets: [{ ...validRelease.assets[0], size: 0 }] }, "194.1"), null);
assert.equal(releaseAsset({ ...validRelease, assets: [{ ...validRelease.assets[0], name: "other.apk" }] }, "194.1"), null);

console.log("Native updater version, release asset, and digest validation tests passed.");

assert.equal(savedDownloadMatches({hasDownload:true,downloadId:123,version:"194.5",sha256:digest},"194.5",digest),true);
assert.equal(savedDownloadMatches({hasDownload:true,downloadId:"123",version:"194.5",sha256:digest.toUpperCase()},"194.5",digest),true);
assert.equal(savedDownloadMatches({hasDownload:true,downloadId:123,version:"194.4",sha256:digest},"194.5",digest),false);
assert.equal(savedDownloadMatches({hasDownload:true,downloadId:123,version:"194.5",sha256:"b".repeat(64)},"194.5",digest),false);
assert.equal(savedDownloadMatches({hasDownload:false,downloadId:123,version:"194.5",sha256:digest},"194.5",digest),false);
assert.equal(savedDownloadMatches({hasDownload:true,downloadId:-1,version:"194.5",sha256:digest},"194.5",digest),false);
console.log("Native updater saved-download recovery tests passed.");

assert.equal(savedDownloadRecoveryAction({hasDownload:true,downloadId:123,version:"194.5",sha256:digest,status:"successful"},"194.5",digest),"install");
assert.equal(savedDownloadRecoveryAction({hasDownload:true,downloadId:123,version:"194.5",sha256:digest,status:"failed"},"194.5",digest),"retry");
assert.equal(savedDownloadRecoveryAction({hasDownload:true,downloadId:123,version:"194.5",sha256:digest,status:"running"},"194.5",digest),"resume");
assert.equal(savedDownloadRecoveryAction({hasDownload:true,downloadId:123,version:"194.4",sha256:digest,status:"successful"},"194.5",digest),null);
console.log("Native updater recovery action tests passed.");

const fs = require("node:fs");
const path = require("node:path");
const updaterSource = fs.readFileSync(path.join(__dirname, "..", "native-updater.js"), "utf8");
const pluginAccessor = updaterSource.slice(updaterSource.indexOf("function plugin()"), updaterSource.indexOf("function compareVersions"));
assert.ok(pluginAccessor.includes('capacitor.registerPlugin(PLUGIN_NAME)'), "Capacitor 7 native plugins must be registered before accessing the plugin proxy");
assert.ok(pluginAccessor.includes("if(updaterPlugin)return updaterPlugin"), "native updater plugin registration must be cached and performed only once");
assert.ok(pluginAccessor.includes("Capacitor 7 does not populate Capacitor.Plugins"), "the Capacitor 7 registration requirement must remain documented beside the fix");

const initSource = updaterSource.slice(updaterSource.indexOf(" function init()"), updaterSource.indexOf(' if(typeof document!=="undefined")'));
const htmlSource = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
assert.ok(htmlSource.includes('<script src="native-updater.js" defer></script>'), "native updater must load as part of the native app document");
assert.ok(updaterSource.includes('document.addEventListener("DOMContentLoaded",init)'), "automatic update initialization must be registered for document startup");
assert.ok(initSource.includes("if(!native)"), "automatic update initialization must tolerate a native bridge that is not ready yet");
assert.ok(htmlSource.includes('id="installedAppVersion"'), "system settings must include a current installed-version label");
assert.ok(initSource.includes('withTimeout(native.getAppInfo(),10000,"설치된 앱 버전 확인").then(app=>{'), "system settings must read the actual installed Android version from the native package");
assert.ok(initSource.includes('installedVersionNode.textContent=version?"현재 사용 버전: v"+version:"현재 버전을 확인할 수 없습니다.";'), "system settings must display the installed version, not the latest release version");
assert.ok(initSource.includes("setTimeout(init,250)"), "automatic update initialization must retry while the native bridge becomes ready");
assert.ok(initSource.includes("startAutomaticCheck();"), "app startup must automatically invoke the non-forced update check");
assert.ok(updaterSource.includes("scheduleAutomaticRetry"), "transient startup failures must trigger bounded automatic retries");
assert.ok(updaterSource.includes("automaticRetryCount>=3"), "automatic retry attempts must be bounded");
assert.ok(updaterSource.includes("checkPromiseForce"), "the updater must track whether an in-flight check is forced");
assert.ok(updaterSource.includes("if(force&&!checkPromiseForce)return checkPromise.then(()=>checkForUpdate(true))"), "manual checks must queue a forced lookup behind an in-flight automatic lookup");
assert.ok(updaterSource.includes('if(result==="unavailable")lastCheckAt=0'), "all unavailable results, including invalid release metadata, must release the retry throttle");
assert.ok(updaterSource.includes("withTimeout(native.getAppInfo(),10000"), "native app-info bridge calls must have a bounded timeout");
assert.ok(updaterSource.includes("withTimeout(native.getInstallStatus(),10000"), "native install-status bridge calls must have a bounded timeout");
assert.ok(updaterSource.includes("withTimeout(fetch(API"), "GitHub release lookup must have a bounded timeout");
assert.ok(updaterSource.includes('if(!version){flushPendingCompletionNotice();return "unavailable";}'), "malformed GitHub release tags must not be reported as an up-to-date app");
assert.ok(updaterSource.includes('console.warn("Music manual update check failed:"'), "unexpected manual-check exceptions must produce visible recovery feedback");
assert.ok(updaterSource.includes("lastCheckAt=0;console.warn(\"Music update check unavailable:\""), "failed checks must release the retry throttle");
assert.ok(!updaterSource.includes("manualCheckRequested"), "manual checks must not be deferred into an unobserved fire-and-forget retry");


const nativeSource = fs.readFileSync(path.join(__dirname, "..", "native", "android", "MusicUpdaterPlugin.java"), "utf8");
const installHandler = updaterSource.slice(updaterSource.indexOf("async function startOrInstall()"), updaterSource.indexOf("async function resumeDownload("));
assert.ok(installHandler.includes("native.installUpdate("), "install action must call the native SHA-256 verifier");
assert.ok(!installHandler.includes("native.getDownloadStatus("), "DownloadManager status must not gate native APK verification");
assert.ok(!updaterSource.includes("musicUpdateDiagnostics") && !updaterSource.includes("getUpdateDiagnostics"), "the temporary updater diagnostics button and UI handler must stay removed");
assert.ok(updaterSource.includes("restoreAfterExternalInstaller"), "updater must reconcile state after returning from Android installer");
assert.ok(updaterSource.includes("showInstallCompleteNotice"), "updater must show a post-install completion notice");
assert.ok(updaterSource.includes("manualUpdateCheckButton"), "settings must provide a permanent manual update-check entry point");
assert.ok(updaterSource.includes("window.MusicUpdater={checkForUpdates:manualCheckForUpdates}"), "manual update action must be exposed for recovery");
assert.ok(updaterSource.includes("deferUpdateVersion(activeRelease?.version)"), "Later must remember the deferred release version");
assert.ok(updaterSource.includes('if(!force&&isUpdateDeferred(version)){flushPendingCompletionNotice();return "deferred";}'), "deferred release must stay dismissed across app restarts until manually requested");
assert.ok(updaterSource.includes("localizeReleaseNotes(release.body,version)"), "release notes must be localized before display");
assert.ok(updaterSource.includes("isInstallVersionActive(current,install)"), "completion notice must require exact installed-version confirmation");
const installStateCheck = updaterSource.slice(updaterSource.indexOf('const install=await withTimeout(native.getInstallStatus()'), updaterSource.indexOf('if(install.status==="permission_required")'));
assert.ok(installStateCheck.includes("pendingCompletionNoticeVersion"), "a confirmed install must be retained for a completion notice");
assert.ok(!installStateCheck.includes("return;"), "a confirmed previous install must not stop release lookup");
assert.ok(!installStateCheck.includes("return;"), "a stale Android success state must not stop release lookup");
assert.ok(updaterSource.includes('dialog.addEventListener("close",()=>{if(pendingCompletionNoticeVersion)setTimeout(flushPendingCompletionNotice,0);});'), "completion notice must wait until an update modal closes");
assert.ok(updaterSource.includes('return "permission_required"') && updaterSource.includes('return "pending_install"'), "intentional installer recovery branches must return explicit outcomes");
const installerWait = updaterSource.slice(updaterSource.indexOf("async function waitForInstallerStatus"), updaterSource.indexOf("async function startOrInstall("));
assert.ok(!installerWait.includes("showInstallCompleteNotice"), "completion notice must wait until app startup confirms the installed version");
assert.ok(updaterSource.includes("music_update_complete_notice_seen_"), "completion notice must not repeat after acknowledgement");
assert.ok(updaterSource.includes('document.visibilityState==="visible")handleAppResume()'), "visibility resume must restore the updater dialog state");
assert.ok(updaterSource.includes('appPlugin.addListener("appStateChange"'), "native app resume must restore the updater dialog state");
assert.ok(!updaterSource.includes('native.getDownloadStatus({downloadId:Number(d.savedDownloadId)})'), "the removed diagnostics UI must not probe or expose a separate download-status report");
assert.ok(nativeSource.includes("private long getLongArgument(PluginCall call, String key, long fallback)"), "native updater must normalize numeric bridge arguments");
assert.ok(nativeSource.includes('getLongArgument(call, "downloadId", -1L)'), "download ID bridge methods must use normalized argument parsing");
assert.ok(nativeSource.includes('다운로드 ID 불일치(requested='), "ID mismatch diagnostics must expose requested and saved values");
for (const field of ["savedDownloadId", "downloadManager", "apkExists", "apkBytes", "apkSha256Matches", "installPermission", "notificationPermission", "notificationsEnabled", "notificationChannelImportance"]) {
  assert.ok(nativeSource.includes('result.put("' + field + '"'), "native diagnostics must report " + field);
}
const installMethodStart = nativeSource.indexOf("public synchronized void installUpdate(");
assert.notEqual(installMethodStart, -1, "native install method must remain discoverable by regression tests");
const nativeInstall = nativeSource.slice(installMethodStart);
assert.ok(nativeInstall.includes("PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)"), "APK installation must use a PackageInstaller full-install session");
assert.ok(nativeInstall.includes("session.commit(statusIntent.getIntentSender())"), "PackageInstaller session must be committed with a result callback");
assert.ok(nativeInstall.includes(".commit();"), "installer session state must be durably saved before PackageInstaller commit");
assert.ok(nativeSource.includes('putString(KEY_URL, raw).commit()'), "download identity must be durably saved before returning to JavaScript");
assert.ok(nativeInstall.includes("public synchronized void installUpdate(PluginCall call)"), "native installer must serialize concurrent install requests");
assert.ok(nativeInstall.includes('"committing".equals(currentInstallStatus)'), "duplicate sessions must be blocked while an install is pending");
assert.ok(nativeInstall.includes("session.fsync(output)"), "APK bytes must be fsynced before session commit");
assert.ok(nativeInstall.includes("getPackageArchiveInfo(apk.getAbsolutePath(), 0)"), "APK package identity must be checked before installation");
assert.ok(nativeInstall.includes("expectedVersion.equals(archive.versionName)"), "APK versionName must match the selected release");
assert.ok(nativeInstall.includes("archiveVersionCode <= installedVersionCode"), "APK versionCode must be newer than the installed app");
assert.ok(nativeInstall.includes("setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED)"), "Android 12+ must explicitly request user confirmation");
assert.ok(nativeInstall.includes("installer.abandonSession(sessionId)"), "partially-created sessions must be abandoned if opening fails");
assert.ok(nativeSource.includes("!getActivity().hasWindowFocus()"), "foreground confirmation fallback must not attempt a background activity launch");
assert.ok(!nativeInstall.includes("Intent.ACTION_VIEW") && !nativeInstall.includes("Intent.ACTION_INSTALL_PACKAGE"), "APK installation must not use generic or deprecated install intents");
const receiverSource = fs.readFileSync(path.join(__dirname, "..", "native", "android", "MusicInstallStatusReceiver.java"), "utf8");
assert.ok(receiverSource.includes("PackageInstaller.STATUS_PENDING_USER_ACTION"), "PackageInstaller user-confirmation callback must be handled");
assert.ok(receiverSource.includes("KEY_CONFIRMATION_URI"), "pending confirmation intent must be persisted for foreground recovery");
assert.ok(receiverSource.includes("edit.commit()"), "installer callback state must be durably saved before receiver exit");
assert.ok(receiverSource.includes("postConfirmationNotification"), "pending confirmation must be surfaced through a notification");
assert.ok(receiverSource.includes("postInstallCompleteNotification"), "successful installation must surface a relaunch notification");
assert.ok(receiverSource.includes("Music 업데이트 완료"), "success notification must clearly identify completed update");
assert.ok(receiverSource.includes("getLaunchIntentForPackage"), "success notification must reopen Music when tapped");
assert.ok(receiverSource.includes("sessionId != currentSession"), "late callbacks from older sessions must not overwrite the active install state");
assert.ok(receiverSource.includes("cancel(sessionId)"), "terminal installer callbacks must clear stale notifications");
assert.ok(receiverSource.includes('putBoolean(KEY_CONFIRMATION_LAUNCHED, false)'), "terminal installer states must clear the previous confirmation-launched marker");
assert.ok(receiverSource.includes("PendingIntent.getActivity"), "notification must open a user-initiated confirmation activity");
assert.ok(!receiverSource.includes("context.startActivity("), "background receiver must never directly launch an activity");
const confirmationActivitySource = fs.readFileSync(path.join(__dirname, "..", "native", "android", "MusicInstallConfirmationActivity.java"), "utf8");
assert.ok(confirmationActivitySource.includes("startActivity(confirmation)"), "confirmation activity must launch the system installer after user interaction");
assert.ok(confirmationActivitySource.includes("KEY_CONFIRMATION_LAUNCHED"), "notification handoff must be persisted to prevent duplicate launches");
assert.ok(confirmationActivitySource.includes("NotificationManagerCompat.from(this).cancel(sessionId)"), "notification must be dismissed after user opens the installer");
assert.ok(nativeSource.includes("public void getInstallStatus("), "native bridge must expose asynchronous installer callback state");
assert.ok(nativeSource.includes("public void launchPendingInstallConfirmation("), "native bridge must provide a foreground confirmation fallback");
assert.ok(nativeSource.includes('putString(KEY_URL, raw)'), "download source URL must be persisted for recovery");
assert.ok(nativeSource.includes('prefs().edit().putString(KEY_URL, raw).apply()'), "reused legacy downloads must backfill their source URL");
assert.ok(nativeSource.includes("uri.getPort() != -1 || uri.getUserInfo() != null"), "download URLs must reject nonstandard ports and user-info authorities");
assert.ok(nativeSource.includes('result.put("url", url)'), "saved download recovery must return the validated source URL");
assert.ok(nativeSource.includes("KEY_INSTALL_VERSION"), "installer status must retain the pending release version across process restarts");
assert.ok(nativeSource.includes("KEY_INSTALL_SHA256"), "installer status must retain the pending release digest across process restarts");
assert.ok(nativeSource.includes('"permission_required"'), "unknown-source permission state must replace stale success state");
assert.ok(nativeSource.includes("notificationChannelImportance"), "diagnostics must expose Android notification channel state");
assert.ok(nativeSource.includes('@Permission(alias = "notifications"'), "notification permission must be declared through Capacitor's permission alias");
assert.ok(nativeSource.includes('requestPermissionForAlias("notifications"'), "Android 13+ notification permission must be requested through Capacitor's permission flow");
assert.ok(updaterSource.includes("native.requestNotificationPermission()"), "updater must request optional notification permission before background handoff");
assert.ok(updaterSource.includes("installActionInProgress"), "permission prompts and app-resume callbacks must not start duplicate install actions");
assert.ok(nativeSource.includes("notificationPermission"), "diagnostics must expose Android notification permission state");
assert.ok(updaterSource.includes('install.status==="permission_required"'), "permission settings return must restore the retry action");
assert.ok(!updaterSource.includes("설치 확인 알림을 보냈습니다"), "updater must not claim a notification was posted when permission may block it");
assert.ok(updaterSource.includes('install.status==="permission_required"'), "permission settings return must restore the retry action");
assert.ok(updaterSource.includes("compareVersions(app.versionName,activeRelease.version)>=0"), "success callback must be checked against the actually installed version");
assert.ok(updaterSource.includes("savedMatchesPending"), "cold-start recovery must not pair a pending session with a different APK");
assert.ok(updaterSource.includes("failed-install download reconciliation failed"), "install validation failures must reconcile cleared or replaced download records");
assert.ok(updaterSource.includes("activeDownloadId=null"), "cleared download records must not leave a stale ID blocking a fresh download");
assert.ok(nativeSource.includes("KEY_INSTALL_STATUS, \"committing\""), "native bridge must record a pending commit instead of claiming the installer opened");
assert.ok(updaterSource.includes("waitForInstallerStatus"), "JavaScript must wait for the PackageInstaller result callback");
assert.ok(updaterSource.includes("native.getInstallStatus()"), "JavaScript must reconcile asynchronous installer results");
assert.ok(updaterSource.includes("pending_user_action_missing_intent"), "JavaScript must surface malformed installer callbacks instead of pretending success");
assert.ok(updaterSource.includes('install.status==="committing"'), "app resume must preserve and display an in-progress installer session");
assert.ok(updaterSource.includes("unfinished installer session must remain recoverable"), "dismissed update dialogs must not hide pending installer sessions on resume");
assert.ok(updaterSource.includes('priorInstall.status==="success"'), "JavaScript must not start another session after a confirmed install");
const workflowSource = fs.readFileSync(path.join(__dirname, "..", ".github", "workflows", "android-native-v194.yml"), "utf8");
assert.ok(workflowSource.includes("MusicInstallStatusReceiver.java"), "Android build must compile the PackageInstaller callback receiver");
assert.ok(workflowSource.includes("MusicInstallConfirmationActivity.java"), "Android build must compile the user-initiated confirmation activity");
assert.ok(workflowSource.includes("MusicInstallConfirmationActivity"), "Android build must register the confirmation activity in the manifest");
assert.ok(workflowSource.includes("android.permission.POST_NOTIFICATIONS"), "Android build must declare optional update notification permission");
assert.ok(workflowSource.includes("Select release version for merged native updates"), "merged native PRs must select the next release version automatically");
assert.ok(workflowSource.includes("git/matching-refs/tags/v194."), "automatic release versioning must inspect existing tags to avoid collisions");
assert.ok(workflowSource.includes("fix/updater-device-diagnostics"), "the updater PR head branch must trigger CI validation on pushes");
assert.ok(workflowSource.includes("ready_for_review"), "marking a draft PR ready must trigger the native CI workflow");
assert.ok(workflowSource.includes("github.ref == 'refs/heads/fix/native-contextual-pronunciation-v194'"), "automatic release publication must be restricted to the native target branch");
assert.ok(workflowSource.includes('if [[ "$GITHUB_EVENT_NAME" == "push" && ( "$GITHUB_REF" == "refs/heads/fix/native-contextual-pronunciation-v194" || "$GITHUB_REF" == "refs/heads/perf/lyric-render-v194.40" ) ]]; then'), "isolated lyric-render branch pushes must select the next patch release version");
assert.ok(workflowSource.includes("version_name = os.environ.get(\"MUSIC_VERSION\", \"194\")"), "Android versionName must use the selected release version");
assert.ok(workflowSource.includes("target_commitish: ${{ github.sha }}"), "automatically created release tags must point to the exact merged commit");
assert.ok(!workflowSource.includes("MERGE_COMMIT_MESSAGE"), "release version selection must not depend on merge-message formatting");
assert.ok(!workflowSource.includes("updater.fileprovider"), "obsolete generic APK FileProvider route must be removed");
assert.ok(nativeInstall.indexOf('actual.toString().equals(expected)') < nativeInstall.indexOf('new PackageInstaller.SessionParams'), "APK SHA-256 must be checked before creating an install session");
console.log("Native updater verified-file install and diagnostic wiring tests passed.");

// No-op release test: this comment intentionally changes no application or test behavior.
