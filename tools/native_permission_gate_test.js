"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(
  path.join(__dirname, "..", "native", "android", "MainActivity.java"),
  "utf8"
);

const required = [
  ["Android 13+ notification permission", "Manifest.permission.POST_NOTIFICATIONS"],
  ["runtime notification request", "requestPermissions("],
  ["denial exits the app", "finishAndRemoveTask()"],
  ["notification settings fallback", "Settings.ACTION_APP_NOTIFICATION_SETTINGS"],
  ["notification state is checked", "areNotificationsEnabled()"],
  ["unknown-source permission state is checked", "canRequestPackageInstalls()"],
  ["per-app unknown-source settings", "Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES"],
  ["package-specific settings URI", '"package:" + getPackageName()'],
  ["permission is rechecked on resume", "public void onResume()"],
  ["gate blocks the app UI", "showPermissionBlocker()"],
  ["gate releases the UI only after permission checks", "completePermissionGate()"]
];

for (const [label, token] of required) {
  assert.ok(source.includes(token), "Missing first-launch permission behavior: " + label);
}
assert.ok(
  source.indexOf("requestNotificationPermissionOrOpenSettings();")
    < source.indexOf("canRequestPackageInstalls()"),
  "Notification permission must be handled before unknown-source installation permission."
);
console.log("Native first-launch permission gate checks passed.");

// Keep this focused permission-gate regression test in the PR CI change set.
