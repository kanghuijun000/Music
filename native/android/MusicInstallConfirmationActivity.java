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
            Intent confirmation;
            if (android.os.Build.VERSION.SDK_INT >= 33) {
                confirmation = getIntent().getParcelableExtra(
                        MusicInstallStatusReceiver.EXTRA_CONFIRMATION_INTENT, Intent.class);
            } else {
                //noinspection deprecation
                confirmation = getIntent().getParcelableExtra(
                        MusicInstallStatusReceiver.EXTRA_CONFIRMATION_INTENT);
            }
            if (confirmation == null) {
                String raw = getIntent().getStringExtra(
                        MusicInstallStatusReceiver.EXTRA_CONFIRMATION_URI);
                if (raw != null && !raw.isEmpty()) {
                    confirmation = Intent.parseUri(raw, Intent.URI_INTENT_SCHEME);
                }
            }
            if (confirmation != null) {
                int sessionId = getIntent().getIntExtra("music_install_session_id", -1);
                getSharedPreferences(MusicInstallStatusReceiver.PREFS, MODE_PRIVATE)
                        .edit().putBoolean(MusicInstallStatusReceiver.KEY_CONFIRMATION_LAUNCHED, true).commit();
                try {
                    startActivity(confirmation);
                    androidx.core.app.NotificationManagerCompat.from(this).cancel(sessionId);
                } catch (Exception launchError) {
                    getSharedPreferences(MusicInstallStatusReceiver.PREFS, MODE_PRIVATE)
                            .edit().putBoolean(MusicInstallStatusReceiver.KEY_CONFIRMATION_LAUNCHED, false).commit();
                    throw launchError;
                }
            }
        } catch (Exception ignored) {
            // The updater retains the pending state so Music can offer a foreground retry.
        } finally {
            finish();
        }
    }
}
