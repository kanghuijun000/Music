package __PACKAGE__;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

/** Persists PackageInstaller results and surfaces user confirmation through a notification. */
public class MusicInstallStatusReceiver extends BroadcastReceiver {
    static final String PREFS = "music_native_updater";
    static final String KEY_STATUS = "install_status";
    static final String KEY_SESSION = "install_session";
    static final String KEY_MESSAGE = "install_message";
    static final String KEY_CONFIRMATION_URI = "install_confirmation_uri";
    static final String KEY_CONFIRMATION_LAUNCHED = "install_confirmation_launched";
    static final String KEY_INSTALL_VERSION = "install_version";
    static final String CHANNEL_ID = "music_app_updates";
    static final String EXTRA_CONFIRMATION_URI = "music_confirmation_uri";
    static final String EXTRA_CONFIRMATION_INTENT = "music_confirmation_intent";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS,
                PackageInstaller.STATUS_FAILURE);
        int sessionId = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1);
        String message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        int currentSession = prefs.getInt(KEY_SESSION, -1);
        if (sessionId < 0) sessionId = currentSession;
        // Ignore late callbacks from a superseded install session.
        if (sessionId < 0 || sessionId != currentSession) return;
        SharedPreferences.Editor edit = prefs.edit()
                .putInt(KEY_SESSION, sessionId)
                .putString(KEY_MESSAGE, message == null ? "" : message);

        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirmation = getConfirmationIntent(intent);
            if (confirmation == null) {
                edit.putString(KEY_STATUS, "pending_user_action_missing_intent")
                        .remove(KEY_CONFIRMATION_URI)
                        .putBoolean(KEY_CONFIRMATION_LAUNCHED, false);
            } else {
                String confirmationUri = confirmation.toUri(Intent.URI_INTENT_SCHEME);
                edit.putString(KEY_STATUS, "pending_user_action")
                        .putString(KEY_CONFIRMATION_URI, confirmationUri)
                        .putBoolean(KEY_CONFIRMATION_LAUNCHED, false);
                if (!edit.commit()) return;
                postConfirmationNotification(context, sessionId, confirmationUri, confirmation);
                return;
            }
        } else if (status == PackageInstaller.STATUS_SUCCESS) {
            edit.putString(KEY_STATUS, "success").remove(KEY_CONFIRMATION_URI)
                    .putBoolean(KEY_CONFIRMATION_LAUNCHED, false);
        } else {
            edit.putString(KEY_STATUS, "failure").remove(KEY_CONFIRMATION_URI)
                    .putBoolean(KEY_CONFIRMATION_LAUNCHED, false);
        }
        if (!edit.commit()) return;
        if (status != PackageInstaller.STATUS_PENDING_USER_ACTION) {
            NotificationManagerCompat.from(context).cancel(sessionId);
        }
        if (status == PackageInstaller.STATUS_SUCCESS) {
            postInstallCompleteNotification(context, sessionId,
                    prefs.getString(KEY_INSTALL_VERSION, ""));
        }
    }

    private void postInstallCompleteNotification(Context context, int sessionId, String version) {
        if (Build.VERSION.SDK_INT >= 33
                && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) return;

        NotificationManagerCompat notifications = NotificationManagerCompat.from(context);
        if (!notifications.areNotificationsEnabled()) return;

        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager manager = context.getSystemService(NotificationManager.class);
            if (manager != null) {
                NotificationChannel channel = new NotificationChannel(
                        CHANNEL_ID, "Music 업데이트", NotificationManager.IMPORTANCE_HIGH);
                channel.setDescription("Music 업데이트 완료 및 실행 안내");
                manager.createNotificationChannel(channel);
            }
        }

        Intent launch = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        if (launch == null) return;
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP
                | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        launch.putExtra("music_update_completed_version", version == null ? "" : version);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent contentIntent = PendingIntent.getActivity(context, sessionId, launch, flags);

        String label = version == null || version.isEmpty() ? "새 버전" : "v" + version;
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle("Music 업데이트 완료")
                .setContentText(label + " 설치가 끝났어요. 눌러서 Music을 다시 실행하세요.")
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setContentIntent(contentIntent);
        try {
            notifications.notify(sessionId, builder.build());
        } catch (SecurityException ignored) {
            // If notifications are disabled, the next Music launch shows the persisted success state.
        }
    }

    private Intent getConfirmationIntent(Intent callback) {
        if (Build.VERSION.SDK_INT >= 33) {
            return callback.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class);
        }
        //noinspection deprecation
        return callback.getParcelableExtra(Intent.EXTRA_INTENT);
    }

    private void postConfirmationNotification(Context context, int sessionId, String confirmationUri, Intent confirmation) {
        if (Build.VERSION.SDK_INT >= 33
                && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) return;

        NotificationManagerCompat notifications = NotificationManagerCompat.from(context);
        if (!notifications.areNotificationsEnabled()) return;

        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager manager = context.getSystemService(NotificationManager.class);
            if (manager != null) {
                NotificationChannel channel = new NotificationChannel(
                        CHANNEL_ID, "Music 업데이트", NotificationManager.IMPORTANCE_HIGH);
                channel.setDescription("Music 업데이트 설치 확인 안내");
                manager.createNotificationChannel(channel);
            }
        }

        Intent open = new Intent(context, MusicInstallConfirmationActivity.class);
        open.setAction(context.getPackageName() + ".OPEN_INSTALL_CONFIRMATION");
        open.putExtra(EXTRA_CONFIRMATION_URI, confirmationUri);
        open.putExtra(EXTRA_CONFIRMATION_INTENT, confirmation);
        open.putExtra("music_install_session_id", sessionId);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent contentIntent = PendingIntent.getActivity(context, sessionId, open, flags);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle("Music 업데이트 설치 대기 중")
                .setContentText("눌러서 Android 설치 확인 화면을 여세요.")
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setContentIntent(contentIntent);
        try {
            notifications.notify(sessionId, builder.build());
        } catch (SecurityException ignored) {
            // Android 13+ notification permission may be denied; foreground resume
            // reconciliation remains available through MusicUpdaterPlugin.
        }
    }
}
