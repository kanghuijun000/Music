package __PACKAGE__;

import android.Manifest;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;

import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;
import android.widget.FrameLayout;
import android.widget.TextView;

import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.BridgeActivity;

/**
 * Requests Android notification permission once on first launch.
 * Notifications are optional; denying them never blocks Music playback or other app features.
 */
public class MainActivity extends BridgeActivity {
    private static final int REQUEST_POST_NOTIFICATIONS = 19401;
    private static final String PERMISSION_PREFS = "music_first_launch_permissions";
    private static final String KEY_NOTIFICATION_REQUESTED = "notification_permission_requested";

    private boolean notificationRequestInFlight = false;
    private boolean permissionDialogShowing = false;
    private boolean permissionGateComplete = false;
    private boolean updateTopicSubscribed = false;
    private FrameLayout permissionBlocker;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MusicUpdaterPlugin.class);
        super.onCreate(savedInstanceState);
        showPermissionBlocker();
        enforcePermissionGate();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        // Keep the latest notification-tap extras available to the Capacitor plugin.
        setIntent(intent);
    }

    @Override
    public void onResume() {
        super.onResume();
        if (permissionGateComplete) {
            // If the user later enables notifications in Android Settings, resume
            // release announcements without showing another permission prompt.
            if (areAppNotificationsAllowed()) {
                createUpdateNotificationChannel();
                subscribeToMusicUpdateNotifications();
            }
            return;
        }
        if (!notificationRequestInFlight && !permissionDialogShowing) {
            enforcePermissionGate();
        }
    }

    @Override
    public void onRequestPermissionsResult(
            int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQUEST_POST_NOTIFICATIONS) return;

        notificationRequestInFlight = false;
        // Notification permission is optional. A denial must never block Music;
        // it only disables notification delivery until the user enables it in Settings.
        enforcePermissionGate();
    }

    private void enforcePermissionGate() {
        if (permissionGateComplete || isFinishing()) return;

        if (Build.VERSION.SDK_INT >= 33
                && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            SharedPreferences prefs = getSharedPreferences(PERMISSION_PREFS, MODE_PRIVATE);
            if (!prefs.getBoolean(KEY_NOTIFICATION_REQUESTED, false)) {
                requestNotificationPermissionOnce();
                return;
            }
            // Already asked and denied: continue silently, without a second prompt.
        }

        if (Build.VERSION.SDK_INT >= 26
                && !getPackageManager().canRequestPackageInstalls()) {
            showUnknownSourcesDialog();
            return;
        }

        completePermissionGate();
    }

    private void requestNotificationPermissionOnce() {
        if (notificationRequestInFlight || permissionDialogShowing) return;

        getSharedPreferences(PERMISSION_PREFS, MODE_PRIVATE).edit()
                .putBoolean(KEY_NOTIFICATION_REQUESTED, true)
                .apply();
        notificationRequestInFlight = true;
        requestPermissions(
                new String[]{Manifest.permission.POST_NOTIFICATIONS},
                REQUEST_POST_NOTIFICATIONS);
    }

    private void showUnknownSourcesDialog() {
        if (permissionDialogShowing || isFinishing()) return;
        permissionDialogShowing = true;
        new AlertDialog.Builder(this)
                .setTitle("앱 설치 허용이 필요합니다")
                .setMessage("Music이 새 버전 APK를 설치할 수 있도록 Android 설정에서 ‘이 출처 허용’을 켜야 합니다.")
                .setCancelable(false)
                .setPositiveButton("허용", (dialog, which) -> {
                    permissionDialogShowing = false;
                    try {
                        Intent settings = new Intent(
                                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                Uri.parse("package:" + getPackageName()));
                        startActivity(settings);
                    } catch (Exception error) {
                        finishAndRemoveTask();
                    }
                })
                .setNegativeButton("종료", (dialog, which) -> finishAndRemoveTask())
                .show();
    }

    private void completePermissionGate() {
        permissionGateComplete = true;
        if (areAppNotificationsAllowed()) {
            createUpdateNotificationChannel();
            subscribeToMusicUpdateNotifications();
        }
        if (permissionBlocker != null) {
            ViewGroup parent = (ViewGroup) permissionBlocker.getParent();
            if (parent != null) parent.removeView(permissionBlocker);
            permissionBlocker = null;
        }
    }

    private void createUpdateNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        android.app.NotificationManager manager =
                (android.app.NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (manager == null) return;
        android.app.NotificationChannel channel = new android.app.NotificationChannel(
                "music_updates",
                "Music 업데이트 알림",
                android.app.NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("새 Music 버전이 출시되었을 때 알려줍니다.");
        manager.createNotificationChannel(channel);
    }

    private boolean areAppNotificationsAllowed() {
        if (!NotificationManagerCompat.from(this).areNotificationsEnabled()) return false;
        return Build.VERSION.SDK_INT < 33
                || ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
    }

    private void subscribeToMusicUpdateNotifications() {
        // Never subscribe while notifications are disabled. onResume retries this
        // after the user explicitly enables notifications in Android Settings.
        if (!areAppNotificationsAllowed() || updateTopicSubscribed
                || FirebaseApp.getApps(this).isEmpty()) return;
        FirebaseMessaging.getInstance().subscribeToTopic("music-updates")
                .addOnCompleteListener(task -> {
                    if (task.isSuccessful()) {
                        updateTopicSubscribed = true;
                    } else {
                        android.util.Log.w("MusicPush", "Could not subscribe to update notifications");
                    }
                });
    }

    private void showPermissionBlocker() {
        View content = findViewById(android.R.id.content);
        if (!(content instanceof FrameLayout)) return;

        permissionBlocker = new FrameLayout(this);
        permissionBlocker.setBackgroundColor(Color.rgb(9, 10, 15));
        permissionBlocker.setClickable(true);
        permissionBlocker.setFocusable(true);
        permissionBlocker.setElevation(10000f);

        TextView message = new TextView(this);
        message.setText("Music을 시작하기 전에 권한 설정이 필요합니다.");
        message.setTextColor(Color.WHITE);
        message.setTextSize(15);
        message.setGravity(Gravity.CENTER);
        message.setPadding(32, 24, 32, 24);

        FrameLayout.LayoutParams messageParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER);
        permissionBlocker.addView(message, messageParams);

        FrameLayout.LayoutParams blockerParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT);
        ((FrameLayout) content).addView(permissionBlocker, blockerParams);
    }
}
