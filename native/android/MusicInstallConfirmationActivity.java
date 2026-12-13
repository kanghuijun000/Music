package __PACKAGE__;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;

/** Opens PackageInstaller confirmation only after the user taps the update notification. */
public class MusicInstallConfirmationActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            String raw = getIntent().getStringExtra(
                    MusicInstallStatusReceiver.EXTRA_CONFIRMATION_URI);
            if (raw != null && !raw.isEmpty()) {
                Intent confirmation = Intent.parseUri(raw, Intent.URI_INTENT_SCHEME);
                startActivity(confirmation);
                int sessionId = getIntent().getIntExtra("music_install_session_id", -1);
                getSharedPreferences(MusicInstallStatusReceiver.PREFS, MODE_PRIVATE)
                        .edit().putBoolean(MusicInstallStatusReceiver.KEY_CONFIRMATION_LAUNCHED, true).apply();
                androidx.core.app.NotificationManagerCompat.from(this).cancel(sessionId);
            }
        } catch (Exception ignored) {
            // The updater retains the pending state so Music can offer a foreground retry.
        } finally {
            finish();
        }
    }
}
