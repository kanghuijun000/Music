package __PACKAGE__;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.content.Intent;
import android.os.Build;
import java.util.Map;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

/**
 * Displays update announcements while Music is already open.
 * Background notification messages are displayed by Firebase's system handler.
 */
public class MusicMessagingService extends FirebaseMessagingService {
    private static final String CHANNEL_ID = "music_updates";
    private static final int NOTIFICATION_ID = 19436;

    @Override
    public void onMessageReceived(RemoteMessage message) {
        RemoteMessage.Notification notification = message.getNotification();
        String title = notification != null && notification.getTitle() != null
                ? notification.getTitle() : "Music 새 업데이트";
        String body = notification != null && notification.getBody() != null
                ? notification.getBody() : "새 버전을 사용할 수 있습니다. Music을 열어 업데이트하세요.";
        showUpdateNotification(title, body, message.getData());
    }

    private void showUpdateNotification(String title, String body, Map<String, String> data) {
        // FCM data may still arrive while notification permission is denied.
        // Do not create a channel or post any app notification in that state.
        if (!NotificationManagerCompat.from(this).areNotificationsEnabled()) return;
        if (Build.VERSION.SDK_INT >= 33
                && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) return;
        createNotificationChannel();

        Intent launchIntent = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (launchIntent == null) return;
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        // Preserve the release marker when the notification is tapped. The app uses
        // this explicit signal to bypass its normal update-check interval.
        if (data != null) {
            for (String key : new String[]{"type", "version", "tag"}) {
                String value = data.get(key);
                if (value != null && !value.isEmpty()) launchIntent.putExtra(key, value);
            }
        }

        PendingIntent pendingIntent = PendingIntent.getActivity(
                this,
                19436,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(getApplicationInfo().icon)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setContentIntent(pendingIntent);

        NotificationManagerCompat.from(this).notify(NOTIFICATION_ID, builder.build());
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager =
                (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Music 업데이트 알림",
                NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("새 Music 버전이 출시되었을 때 알려줍니다.");
        manager.createNotificationChannel(channel);
    }
}
