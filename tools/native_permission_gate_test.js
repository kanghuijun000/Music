"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const activity = fs.readFileSync(path.join(root, "native/android/MainActivity.java"), "utf8");
const service = fs.readFileSync(path.join(root, "native/android/MusicMessagingService.java"), "utf8");
const updater = fs.readFileSync(path.join(root, "native/android/MusicUpdaterPlugin.java"), "utf8");

const required = [
  ["Android 13+ notification permission", "Manifest.permission.POST_NOTIFICATIONS"],
  ["native first-launch system prompt", "requestPermissions("],
  ["first-request state persisted", "KEY_NOTIFICATION_REQUESTED"],
  ["denial does not terminate Music", "Notification permission is optional"],
  ["denial continues normal permission flow", "enforcePermissionGate();"],
  ["notification setting state is checked", "NotificationManagerCompat.from(this).areNotificationsEnabled()"],
  ["unknown-source permission state is checked", "canRequestPackageInstalls()"],
  ["per-app unknown-source settings", "Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES"],
  ["permission is rechecked on resume", "public void onResume()"],
  ["gate blocks the app only while checking", "showPermissionBlocker()"],
  ["app UI is released after checks", "completePermissionGate()"],
  ["push subscription requires notification permission", "!areAppNotificationsAllowed()"],
  ["foreground push checks notification permission", "POST_NOTIFICATIONS"],
  ["denied update downloads hide system notification", "DownloadManager.Request.VISIBILITY_HIDDEN"],
  ["updater only reads permission state", "only reads the current state"]
];
for (const [label, token] of required) {
  assert.ok(
    activity.includes(token) || service.includes(token) || updater.includes(token),
    "Missing first-launch notification behavior: " + label
  );
}
assert.ok(
  activity.indexOf("requestNotificationPermissionOnce();")
    < activity.indexOf("canRequestPackageInstalls()"),
  "The first-launch notification permission prompt must precede the install-source settings dialog."
);
assert.ok(
  !activity.includes("showNotificationSettingsDialog"),
  "A denied notification permission must not trigger a custom nag dialog."
);
assert.ok(
  !updater.includes("requestPermissionForAlias"),
  "The updater must not request notification permission a second time."
);
assert.ok(
  service.indexOf("areNotificationsEnabled()") < service.indexOf("NotificationManagerCompat.from(this).notify"),
  "Foreground push must verify notifications are enabled before posting."
);
console.log("Native first-launch optional notification permission checks passed.");
