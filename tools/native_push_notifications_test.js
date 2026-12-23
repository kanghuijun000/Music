const fs = require("fs");
const assert = require("assert");

const activity = fs.readFileSync("native/android/MainActivity.java", "utf8");
const service = fs.readFileSync("native/android/MusicMessagingService.java", "utf8");
const workflow = fs.readFileSync(".github/workflows/android-native-v194.yml", "utf8");

assert(activity.includes('subscribeToTopic("music-updates")'), "native app must subscribe to the release topic");
assert(activity.includes('FirebaseApp.getApps(this).isEmpty()'), "Firebase must remain optional until configured");
assert(activity.includes('"music_updates"'), "notification channel must be created by the app");
assert(service.includes("extends FirebaseMessagingService"), "native messaging service must handle foreground messages");
assert(service.includes("getLaunchIntentForPackage"), "notification tap must open Music");
assert(service.includes('message.getData()'), "foreground notifications must preserve the release data payload");
assert(service.includes('launchIntent.putExtra(key, value)'), "foreground notification taps must forward the release marker");
assert(activity.includes("onNewIntent(Intent intent)"), "notification taps into an existing activity must refresh its intent");
assert(activity.includes("setIntent(intent)"), "latest notification intent must be available to the native bridge");
const updaterPlugin = fs.readFileSync("native/android/MusicUpdaterPlugin.java", "utf8");
const updater = fs.readFileSync("native-updater.js", "utf8");
assert(updaterPlugin.includes("consumeUpdateNotificationLaunch"), "native bridge must expose notification launch detection");
assert(updaterPlugin.includes('"update_available"'), "notification launch detection must validate update messages");
assert(updater.includes("consumeUpdateNotificationLaunch(native)"), "web updater must consume notification launch signals");
assert(updater.includes("await checkForUpdate(true)"), "notification taps must bypass the regular update-check interval");
assert(workflow.includes("MUSIC_FIREBASE_ANDROID_CONFIG_JSON"), "workflow must accept Firebase Android config");
assert(workflow.includes("MUSIC_FIREBASE_SERVICE_ACCOUNT_JSON"), "workflow must accept Firebase sender credentials");
assert(workflow.includes('topic: "music-updates"'), "release workflow must target subscribed Music devices");
assert(workflow.indexOf("Notify Music Android devices") > workflow.indexOf("Publish versioned GitHub Release"), "push must only be sent after release publication");

assert(service.includes("areNotificationsEnabled()"), "foreground push must respect app notification settings");
assert(service.includes("POST_NOTIFICATIONS"), "foreground push must respect Android 13+ runtime permission");
assert(activity.includes("if (!areAppNotificationsAllowed()) return;"), "devices with denied notifications must not subscribe to push");
assert(updaterPlugin.includes("VISIBILITY_HIDDEN"), "update downloads must not post system notifications when permission is denied");
assert(!updaterPlugin.includes("requestPermissionForAlias"), "updater must not show a second notification permission prompt");
console.log("Native Music update push notification integration checks passed.");
