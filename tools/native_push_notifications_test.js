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
assert(workflow.includes("MUSIC_FIREBASE_ANDROID_CONFIG_BASE64"), "workflow must accept Firebase Android config");
assert(workflow.includes("MUSIC_FIREBASE_SERVICE_ACCOUNT_JSON"), "workflow must accept Firebase sender credentials");
assert(workflow.includes('topic: "music-updates"'), "release workflow must target subscribed Music devices");
assert(workflow.indexOf("Notify Music Android devices") > workflow.indexOf("Publish versioned GitHub Release"), "push must only be sent after release publication");
console.log("Native Music update push notification integration checks passed.");
