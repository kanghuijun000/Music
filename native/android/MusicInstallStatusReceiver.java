package __PACKAGE__;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.os.Build;

/** Receives PackageInstaller session results and opens the system confirmation UI. */
public class MusicInstallStatusReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS,
                PackageInstaller.STATUS_FAILURE);
        if (status != PackageInstaller.STATUS_PENDING_USER_ACTION) return;

        Intent confirmation;
        if (Build.VERSION.SDK_INT >= 33) {
            confirmation = intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class);
        } else {
            //noinspection deprecation
            confirmation = intent.getParcelableExtra(Intent.EXTRA_INTENT);
        }
        if (confirmation == null) return;
        confirmation.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        context.startActivity(confirmation);
    }
}
