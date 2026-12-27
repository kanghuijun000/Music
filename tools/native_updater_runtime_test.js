"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const updaterSource = fs.readFileSync(path.join(__dirname, "..", "native-updater.js"), "utf8");
assert.ok(updaterSource.includes("이전 다운로드 기록을 확인할 수 없어요. 업데이트 파일을 다시 받으면 설치를 계속할 수 있습니다."),"missing DownloadManager metadata must not be described as a missing APK file");
assert.ok(!updaterSource.includes("저장된 업데이트 파일을 찾지 못했어요. 다시 다운로드할 수 있습니다."),"avoid falsely reporting that the saved APK file itself is missing");
assert.ok(updaterSource.includes('actionNode.textContent="다시 다운로드"'),"keep the recovery action available when DownloadManager metadata is unavailable");
const digest = "a".repeat(64);
function release(version) {
  return {
    tag_name: "v" + version,
    draft: false,
    prerelease: false,
    body: "Updater runtime regression test",
    assets: [{
      name: "Music-v" + version + ".apk",
      browser_download_url: "https://github.com/kanghuijun000/Music/releases/download/v" + version + "/Music-v" + version + ".apk",
      digest: "sha256:" + digest,
      size: 123456
    }]
  };
}
function responseFor(value, ok = true, status = 200) {
  return { ok, status, json: async () => value };
}
function makeHarness(options = {}) {
  const listeners = {};
  const dialogs = [];
  const alerts = [];
  const warnings = [];
  const storage = new Map(Object.entries(options.storage || {}));
  let fetchCount = 0;
  class FakeElement {
    constructor(tag) {
      this.tagName = tag;
      this.listeners = {};
      this.childrenById = {};
      this.style = {};
      this.open = false;
      this.disabled = false;
      this.textContent = "";
      this._innerHTML = "";
      if (tag === "dialog") dialogs.push(this);
    }
    set innerHTML(value) {
      this._innerHTML = value;
      for (const match of String(value).matchAll(/\bid="([^"]+)"/g)) {
        if (!this.childrenById[match[1]]) this.childrenById[match[1]] = new FakeElement("div");
      }
    }
    get innerHTML() { return this._innerHTML; }
    querySelector(selector) {
      const id = String(selector).replace(/^#/, "");
      if (!this.childrenById[id]) this.childrenById[id] = new FakeElement("div");
      return this.childrenById[id];
    }
    addEventListener(name, callback) {
      (this.listeners[name] ||= []).push(callback);
    }
    dispatch(name, event = {}) {
      for (const callback of this.listeners[name] || []) callback(event);
    }
    showModal() {
      if (dialogs.some(item => item !== this && item.open)) {
        throw new Error("InvalidStateError: another modal dialog is already open");
      }
      this.open = true;
    }
    close() {
      if (!this.open) return;
      this.open = false;
      this.dispatch("close");
    }
    remove() {
      this.removed = true;
      const index = dialogs.indexOf(this);
      if (index >= 0) dialogs.splice(index, 1);
    }
  }
  const manualButton = new FakeElement("button");
  const settingsDialog = new FakeElement("dialog");
  const document = {
    visibilityState: "visible",
    head: { append() {} },
    body: { append(element) { element.parentNode = this; } },
    createElement(tag) { return new FakeElement(tag); },
    addEventListener(name, callback) { (listeners[name] ||= []).push(callback); },
    getElementById(id) {
      if (id === "manualUpdateCheckButton") return manualButton;
      if (id === "settingsDialog") return settingsDialog;
      return null;
    }
  };
  const native = {
    getAppInfo: async () => ({ packageName: "com.kanghuijun.music.v194", versionName: options.currentVersion || "194.12" }),
    getInstallStatus: async () => options.installStatus || { status: "none", version: "" },
    getSavedDownload: async () => ({ hasDownload: false }),
    clearDownload: async () => ({}),
    getUpdateDiagnostics: async () => ({}),
    getDownloadStatus: async () => ({})
  };
  const window = {
    Capacitor: { registerPlugin: () => native },
    alert(message) { alerts.push(String(message)); },
    addEventListener() {}
  };
  const sandbox = {
    window,
    document,
    navigator: { clipboard: { writeText: async () => {} } },
    localStorage: {
      getItem(key) { return storage.has(key) ? storage.get(key) : null; },
      setItem(key, value) { storage.set(key, String(value)); },
      removeItem(key) { storage.delete(key); }
    },
    fetch: async (...args) => {
      fetchCount++;
      if (options.fetchImpl) return options.fetchImpl(fetchCount, ...args);
      return responseFor(release(options.latestVersion || "194.17"));
    },
    console: { warn(...args) { warnings.push(args.join(" ")); }, log() {} },
    setTimeout,
    clearTimeout,
    Promise,
    Date
  };
  vm.runInNewContext(updaterSource, sandbox, { filename: "native-updater.js" });
  return {
    window, document, dialogs, alerts, warnings, manualButton, settingsDialog,
    get fetchCount() { return fetchCount; },
    ready() { for (const callback of listeners.DOMContentLoaded || []) callback(); },
    async waitFor(predicate, label) {
      for (let i = 0; i < 100; i++) {
        if (predicate()) return;
        await new Promise(resolve => setTimeout(resolve, 5));
      }
      throw new Error("Timed out waiting for " + label);
    },
    updateDialog() { return dialogs.find(item => item.tagName === "dialog" && item._innerHTML.includes("MUSIC UPDATE") && item._innerHTML.includes("musicUpdateAction")); },
    completionDialog() { return dialogs.find(item => item.tagName === "dialog" && item._innerHTML.includes("musicUpdateCompleteDialog") === false && item._innerHTML.includes("업데이트가 완료됐어요")); }
  };
}

async function testPersistentSuccessDoesNotBlockUpdate() {
  const h = makeHarness({ currentVersion: "194.12", installStatus: { status: "success", version: "194.12" }, latestVersion: "194.17" });
  h.ready();
  await h.waitFor(() => h.fetchCount === 1 && h.updateDialog()?.open, "update dialog after persisted install success");
  assert.equal(h.updateDialog().open, true, "a persisted success state must not suppress a newer release dialog");
  assert.equal(h.dialogs.filter(dialog => dialog.open).length, 1, "two modal dialogs must never be opened at once");
  assert.equal(h.completionDialog()?.open || false, false, "completion notice must wait behind the update dialog");
  h.updateDialog().close();
  await h.waitFor(() => h.completionDialog()?.open, "queued install completion notice after update dialog closes");
  assert.equal(h.dialogs.filter(dialog => dialog.open).length, 1, "completion notice must open only after the update dialog closes");
}
async function testUpdateDialogWaitsForExistingCompletionDialog() {
  const h = makeHarness({
    currentVersion: "194.12",
    installStatus: { status: "success", version: "194.12" },
    fetchImpl: async count => responseFor(release(count === 1 ? "194.12" : "194.17"))
  });
  h.ready();
  await h.waitFor(() => h.completionDialog()?.open, "initial completion notice");
  const result = await h.window.MusicUpdater.checkForUpdates();
  assert.equal(result, "update_available");
  assert.equal(h.completionDialog().open, true, "the existing completion dialog must remain the only modal until closed");
  assert.equal(h.updateDialog()?.open || false, false, "the update dialog must be queued behind an existing completion dialog");
  h.completionDialog().close();
  await h.waitFor(() => h.updateDialog()?.open, "queued update dialog after completion notice closes");
  assert.equal(h.dialogs.filter(dialog => dialog.open).length, 1, "the queued update dialog must open without modal overlap");
}
async function testStaleSuccessVersionDoesNotBlockUpdate() {
  const h = makeHarness({ currentVersion: "194.12", installStatus: { status: "success", version: "194.11" }, latestVersion: "194.17" });
  h.ready();
  await h.waitFor(() => h.updateDialog()?.open, "update dialog after stale success version");
  assert.equal(h.updateDialog().open, true);
}
async function testLatestVersionStillShowsCompletionNotice() {
  const h = makeHarness({ currentVersion: "194.12", installStatus: { status: "success", version: "194.12" }, latestVersion: "194.12" });
  h.ready();
  await h.waitFor(() => h.completionDialog()?.open, "completion notice when installed version is latest");
  assert.equal(h.fetchCount, 1, "release lookup must still happen before showing the completion notice");
  assert.equal(h.dialogs.filter(dialog => dialog.open).length, 1);
}
async function testManualCheckQueuesAfterStartupFailure() {
  let releaseGateResolve;
  const releaseGate = new Promise(resolve => { releaseGateResolve = resolve; });
  const h = makeHarness({
    currentVersion: "194.12",
    latestVersion: "194.17",
    fetchImpl: async count => count === 1 ? releaseGate : responseFor(release("194.17"))
  });
  h.ready();
  await h.waitFor(() => h.fetchCount === 1, "automatic startup fetch");
  const manualPromise = h.window.MusicUpdater.checkForUpdates();
  releaseGateResolve(responseFor({}, false, 503));
  const result = await manualPromise;
  assert.equal(result, "update_available", "manual check must run a forced lookup after the failed startup lookup");
  assert.equal(h.fetchCount, 2, "manual check must not merely inherit the failed automatic result");
  assert.equal(h.updateDialog()?.open, true);
}
async function testManualCheckOverridesDeferredRelease() {
  const h = makeHarness({
    currentVersion: "194.12",
    latestVersion: "194.17",
    storage: { music_update_deferred_version_v1: "194.17" }
  });
  h.ready();
  await h.waitFor(() => h.fetchCount === 1, "automatic deferred lookup");
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(h.updateDialog()?.open || false, false, "automatic check must respect Later");
  const result = await h.window.MusicUpdater.checkForUpdates();
  assert.equal(result, "update_available", "manual check must override the deferred version");
  assert.equal(h.fetchCount, 2);
  assert.equal(h.updateDialog()?.open, true);
}
async function testManualFailureGivesFeedback() {
  const h = makeHarness({ fetchImpl: async () => responseFor({}, false, 503) });
  h.ready();
  await h.waitFor(() => h.fetchCount === 1, "startup failed lookup");
  await new Promise(resolve => setTimeout(resolve, 10));
  const result = await h.window.MusicUpdater.checkForUpdates();
  assert.equal(result, "unavailable");
  assert.ok(h.alerts.some(message => message.includes("업데이트 정보를 확인하지 못했어요")), "manual failure must provide visible feedback");
}
(async () => {
  await testPersistentSuccessDoesNotBlockUpdate();
  await testUpdateDialogWaitsForExistingCompletionDialog();
  await testStaleSuccessVersionDoesNotBlockUpdate();
  await testLatestVersionStillShowsCompletionNotice();
  await testManualCheckQueuesAfterStartupFailure();
  await testManualCheckOverridesDeferredRelease();
  await testManualFailureGivesFeedback();
  console.log("Native updater runtime tests passed: persisted success, stale success, bidirectional modal sequencing, latest release, queued manual check, deferred override, and manual failure feedback.");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
