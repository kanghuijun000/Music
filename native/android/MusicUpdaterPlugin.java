package __PACKAGE__;

import android.app.DownloadManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileInputStream;
import java.io.OutputStream;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.regex.Pattern;

@CapacitorPlugin(name = "MusicUpdater", permissions = {
        @Permission(alias = "notifications", strings = { android.Manifest.permission.POST_NOTIFICATIONS })
})
public class MusicUpdaterPlugin extends Plugin {
    private static final String APK_NAME = "Music-update.apk";
    private static final String PREFS = "music_native_updater";
    private static final String KEY_ID = "download_id";
    private static final String KEY_VERSION = "download_version";
    private static final String KEY_SHA256 = "download_sha256";
    private static final String KEY_URL = "download_url";
    private static final String KEY_INSTALL_STATUS = "install_status";
    private static final String KEY_INSTALL_VERSION = "install_version";
    private static final String KEY_INSTALL_SHA256 = "install_sha256";
    private static final String KEY_INSTALL_SESSION = "install_session";
    private static final String KEY_INSTALL_MESSAGE = "install_message";
    private static final String KEY_CONFIRMATION_URI = "install_confirmation_uri";
    private static final String KEY_CONFIRMATION_LAUNCHED = "install_confirmation_launched";
    private static final Pattern VERSION = Pattern.compile("\\d+(?:\\.\\d+)*");
    private static final Pattern RELEASE_PATH = Pattern.compile(
            "^/kanghuijun000/Music/releases/download/v(\\d+(?:\\.\\d+)*)/Music-v\\1\\.apk$");

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    // Normalize bridge values because Capacitor may expose numeric arguments as Integer, Long, or String.
    private long getLongArgument(PluginCall call, String key, long fallback) {
        Object value = call.getData().opt(key);
        if (value instanceof Number) return ((Number) value).longValue();
        if (value instanceof String) {
            try { return Long.parseLong(((String) value).trim()); }
            catch (NumberFormatException ignored) { return fallback; }
        }
        return fallback;
    }

    private File apkFile() {
        File folder = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        return folder == null ? null : new File(folder, APK_NAME);
    }

    private void clearSavedDownload(boolean cancel) {
        long id = prefs().getLong(KEY_ID, -1L);
        if (cancel && id >= 0) {
            try {
                DownloadManager manager = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
                manager.remove(id);
            } catch (Exception ignored) { }
        }
        File apk = apkFile();
        if (apk != null && apk.exists()) apk.delete();
        prefs().edit().remove(KEY_ID).remove(KEY_VERSION).remove(KEY_SHA256).remove(KEY_URL).apply();
    }

    private int downloadStatus(DownloadManager manager, long id, Cursor[] holder) {
        Cursor cursor = manager.query(new DownloadManager.Query().setFilterById(id));
        holder[0] = cursor;
        if (cursor == null || !cursor.moveToFirst()) return -1;
        return cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
    }

    // DownloadManager's database row can be unavailable even while its completed
    // APK remains in the app-private destination. The saved SHA-256 is the authority:
    // only a complete byte-for-byte match may be treated as a completed download.
    private boolean apkMatchesSha256(String expected) {
        if (expected == null || !Pattern.matches("[a-f0-9]{64}", expected)) return false;
        File apk = apkFile();
        if (apk == null || !apk.isFile() || apk.length() == 0) return false;
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            try (FileInputStream input = new FileInputStream(apk)) {
                byte[] buffer = new byte[8192];
                int count;
                while ((count = input.read(buffer)) > 0) digest.update(buffer, 0, count);
            }
            StringBuilder actual = new StringBuilder();
            for (byte value : digest.digest()) actual.append(String.format(Locale.US, "%02x", value & 0xff));
            return actual.toString().equals(expected.toLowerCase(Locale.US));
        } catch (Exception ignored) {
            return false;
        }
    }

    @PluginMethod
    public void consumeUpdateNotificationLaunch(PluginCall call) {
        JSObject result = new JSObject();
        boolean openedFromUpdateNotification = false;
        Intent launchIntent = getActivity() == null ? null : getActivity().getIntent();
        if (launchIntent != null) {
            String type = launchIntent.getStringExtra("type");
            String version = launchIntent.getStringExtra("version");
            String tag = launchIntent.getStringExtra("tag");
            openedFromUpdateNotification = "update_available".equals(type)
                    && version != null && version.matches("\\d+(?:\\.\\d+)*")
                    && tag != null && tag.equals("v" + version);
            if (openedFromUpdateNotification) {
                // Consume once so later ordinary resumes do not repeatedly force checks.
                launchIntent.removeExtra("type");
                launchIntent.removeExtra("version");
                launchIntent.removeExtra("tag");
                getActivity().setIntent(launchIntent);
            }
        }
        result.put("openedFromUpdateNotification", openedFromUpdateNotification);
        call.resolve(result);
    }

    @PluginMethod
    public void getAppInfo(PluginCall call) {
        try {
            PackageInfo info = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            long code = Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
            JSObject result = new JSObject();
            result.put("versionName", info.versionName == null ? "0" : info.versionName);
            result.put("versionCode", code);
            result.put("packageName", getContext().getPackageName());
            call.resolve(result);
        } catch (Exception error) {
            call.reject("앱 버전을 읽지 못했습니다.", error);
        }
    }

    @PluginMethod
    public void getUpdateDiagnostics(PluginCall call) {
        JSObject result = new JSObject();
        Cursor cursor = null;
        try {
            long id = prefs().getLong(KEY_ID, -1L);
            String version = prefs().getString(KEY_VERSION, "");
            String expected = prefs().getString(KEY_SHA256, "");
            result.put("savedDownloadId", id);
            result.put("savedVersion", version);
            result.put("savedSha256Prefix", expected.length() >= 12 ? expected.substring(0, 12) : expected);

            DownloadManager manager = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
            try {
                if (id < 0) {
                    result.put("downloadManager", "no_saved_id");
                } else {
                    cursor = manager.query(new DownloadManager.Query().setFilterById(id));
                    if (cursor == null) {
                        result.put("downloadManager", "null_cursor");
                    } else if (!cursor.moveToFirst()) {
                        result.put("downloadManager", "row_missing");
                    } else {
                        int status = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                        result.put("downloadManager", "row_found");
                        result.put("downloadStatus", status);
                        result.put("downloadReason", status == DownloadManager.STATUS_FAILED
                                ? cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON)) : 0);
                        result.put("bytesDownloaded", cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR)));
                        result.put("totalBytes", cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES)));
                    }
                }
            } catch (Exception queryError) {
                result.put("downloadManager", "query_error");
                result.put("downloadManagerError", queryError.getClass().getSimpleName());
            }

            File apk = apkFile();
            boolean exists = apk != null && apk.isFile();
            result.put("apkExists", exists);
            result.put("apkBytes", exists ? apk.length() : 0L);
            String actual = "";
            if (exists && apk.length() > 0) {
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                try (FileInputStream input = new FileInputStream(apk)) {
                    byte[] buffer = new byte[8192];
                    int count;
                    while ((count = input.read(buffer)) > 0) digest.update(buffer, 0, count);
                }
                StringBuilder hex = new StringBuilder();
                for (byte value : digest.digest()) hex.append(String.format(Locale.US, "%02x", value & 0xff));
                actual = hex.toString();
            }
            result.put("apkSha256Prefix", actual.length() >= 12 ? actual.substring(0, 12) : actual);
            result.put("apkSha256Matches", !actual.isEmpty() && actual.equals(expected));
            result.put("installPermission", Build.VERSION.SDK_INT < 26
                    || getContext().getPackageManager().canRequestPackageInstalls());
            result.put("notificationPermission", Build.VERSION.SDK_INT < 33
                    || androidx.core.content.ContextCompat.checkSelfPermission(
                            getContext(), android.Manifest.permission.POST_NOTIFICATIONS)
                    == android.content.pm.PackageManager.PERMISSION_GRANTED);
            androidx.core.app.NotificationManagerCompat notificationManager =
                    androidx.core.app.NotificationManagerCompat.from(getContext());
            result.put("notificationsEnabled", notificationManager.areNotificationsEnabled());
            if (Build.VERSION.SDK_INT >= 26) {
                android.app.NotificationManager systemNotifications =
                        getContext().getSystemService(android.app.NotificationManager.class);
                android.app.NotificationChannel updateChannel = systemNotifications == null
                        ? null : systemNotifications.getNotificationChannel(
                                MusicInstallStatusReceiver.CHANNEL_ID);
                result.put("notificationChannelImportance", updateChannel == null
                        ? "not_created" : updateChannel.getImportance());
            }
            result.put("installStatus", prefs().getString(KEY_INSTALL_STATUS, "none"));
            result.put("installSessionId", prefs().getInt(KEY_INSTALL_SESSION, -1));
            result.put("installVersion", prefs().getString(KEY_INSTALL_VERSION, ""));
            String installSha = prefs().getString(KEY_INSTALL_SHA256, "");
            result.put("installSha256Prefix", installSha.length() >= 12 ? installSha.substring(0, 12) : installSha);
            result.put("installMessage", prefs().getString(KEY_INSTALL_MESSAGE, ""));
        } catch (Exception error) {
            result.put("diagnosticError", error.getClass().getSimpleName());
        } finally {
            if (cursor != null) cursor.close();
        }
        call.resolve(result);
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        // The system permission is requested once at first launch by MainActivity.
        // This updater API only reads the current state; it must never prompt again.
        boolean granted = Build.VERSION.SDK_INT < 33
                || (androidx.core.content.ContextCompat.checkSelfPermission(
                        getContext(), android.Manifest.permission.POST_NOTIFICATIONS)
                == android.content.pm.PackageManager.PERMISSION_GRANTED
                && androidx.core.app.NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
        JSObject result = new JSObject();
        result.put("granted", granted);
        call.resolve(result);
    }

    @PluginMethod
    public void getInstallStatus(PluginCall call) {
        JSObject result = new JSObject();
        String status = prefs().getString(KEY_INSTALL_STATUS, "none");
        result.put("status", status);
        result.put("sessionId", prefs().getInt(KEY_INSTALL_SESSION, -1));
        result.put("message", prefs().getString(KEY_INSTALL_MESSAGE, ""));
        result.put("version", prefs().getString(KEY_INSTALL_VERSION, ""));
        result.put("sha256", prefs().getString(KEY_INSTALL_SHA256, ""));
        result.put("hasConfirmationIntent", !prefs().getString(KEY_CONFIRMATION_URI, "").isEmpty());
        result.put("confirmationLaunched", prefs().getBoolean(KEY_CONFIRMATION_LAUNCHED, false));
        call.resolve(result);
    }

    @PluginMethod
    public void launchPendingInstallConfirmation(PluginCall call) {
        String status = prefs().getString(KEY_INSTALL_STATUS, "none");
        String raw = prefs().getString(KEY_CONFIRMATION_URI, "");
        if (!"pending_user_action".equals(status) || raw.isEmpty()) {
            call.reject("열 수 있는 Android 설치 확인 화면이 없습니다.");
            return;
        }
        try {
            Intent confirmation = Intent.parseUri(raw, Intent.URI_INTENT_SCHEME);
            if (getActivity() == null || getActivity().isFinishing()
                    || getActivity().isDestroyed() || !getActivity().hasWindowFocus()) {
                call.reject("Music이 화면에 표시된 상태에서 다시 시도해 주세요.");
                return;
            }
            if (!prefs().edit().putBoolean(KEY_CONFIRMATION_LAUNCHED, true).commit()) {
                call.reject("설치 화면 상태를 저장하지 못했습니다. 다시 시도해 주세요.");
                return;
            }
            try {
                getActivity().startActivity(confirmation);
            } catch (Exception launchError) {
                prefs().edit().putBoolean(KEY_CONFIRMATION_LAUNCHED, false).commit();
                throw launchError;
            }
            androidx.core.app.NotificationManagerCompat.from(getContext())
                    .cancel(prefs().getInt(KEY_INSTALL_SESSION, -1));
            JSObject result = new JSObject();
            result.put("launched", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Android 설치 확인 화면을 열지 못했습니다.", error);
        }
    }

    @PluginMethod
    public void getSavedDownload(PluginCall call) {
        long id = prefs().getLong(KEY_ID, -1L);
        String version = prefs().getString(KEY_VERSION, "");
        String sha = prefs().getString(KEY_SHA256, "");
        String url = prefs().getString(KEY_URL, "");
        JSObject result = new JSObject();
        if (id < 0 || version.isEmpty() || sha.isEmpty()) {
            result.put("hasDownload", false);
            call.resolve(result);
            return;
        }
        DownloadManager manager = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
        Cursor[] holder = new Cursor[1];
        try {
            int status;
            try {
                status = downloadStatus(manager, id, holder);
            } catch (Exception queryError) {
                status = -1;
            }
            if (status < 0 && apkMatchesSha256(sha)) {
                File apk = apkFile();
                result.put("hasDownload", true);
                result.put("downloadId", id);
                result.put("version", version);
                result.put("sha256", sha);
                result.put("url", url);
                result.put("status", "successful");
                result.put("bytesDownloaded", apk.length());
                result.put("totalBytes", apk.length());
            } else if (status < 0) {
                // Keep the saved request while the row is temporarily unavailable.
                result.put("hasDownload", true);
                result.put("downloadId", id);
                result.put("version", version);
                result.put("sha256", sha);
                result.put("url", url);
                result.put("status", "pending");
                result.put("notFound", true);
                result.put("bytesDownloaded", 0);
                result.put("totalBytes", 0);
            } else {
                long done = holder[0].getLong(holder[0].getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
                long total = holder[0].getLong(holder[0].getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
                String label = status == DownloadManager.STATUS_SUCCESSFUL ? "successful"
                        : status == DownloadManager.STATUS_FAILED ? "failed"
                        : status == DownloadManager.STATUS_PAUSED ? "paused"
                        : status == DownloadManager.STATUS_RUNNING ? "running" : "pending";
                result.put("hasDownload", true);
                result.put("downloadId", id);
                result.put("version", version);
                result.put("sha256", sha);
                result.put("url", url);
                result.put("status", label);
                result.put("bytesDownloaded", done);
                result.put("totalBytes", total);
            }
            call.resolve(result);
        } catch (Exception error) {
            call.reject("저장된 다운로드 정보를 읽지 못했습니다.", error);
        } finally {
            if (holder[0] != null) holder[0].close();
        }
    }

    @PluginMethod
    public void startDownload(PluginCall call) {
        try {
            String raw = call.getString("url");
            String version = call.getString("version", "");
            String sha = call.getString("sha256", "").toLowerCase(Locale.US);
            Uri uri = raw == null ? null : Uri.parse(raw);
            String path = uri == null ? "" : uri.getPath();
            if (uri == null || !"https".equalsIgnoreCase(uri.getScheme())
                    || !"github.com".equalsIgnoreCase(uri.getHost())
                    || uri.getPort() != -1 || uri.getUserInfo() != null
                    || uri.getFragment() != null
                    || path == null || !RELEASE_PATH.matcher(path).matches()
                    || !VERSION.matcher(version).matches()
                    || !path.endsWith("/Music-v" + version + ".apk")
                    || !Pattern.matches("[a-f0-9]{64}", sha)) {
                call.reject("허용되지 않은 업데이트 주소 또는 검증 정보입니다.");
                return;
            }

            long savedId = prefs().getLong(KEY_ID, -1L);
            String savedVersion = prefs().getString(KEY_VERSION, "");
            String savedSha = prefs().getString(KEY_SHA256, "");
            if (savedId >= 0 && version.equals(savedVersion) && sha.equals(savedSha)) {
                // Backfill the source URL for downloads created by older updater builds.
                prefs().edit().putString(KEY_URL, raw).apply();
                DownloadManager existingManager = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
                Cursor[] holder = new Cursor[1];
                try {
                    int status = downloadStatus(existingManager, savedId, holder);
                    if (status == DownloadManager.STATUS_RUNNING || status == DownloadManager.STATUS_PENDING
                            || status == DownloadManager.STATUS_PAUSED || status == DownloadManager.STATUS_SUCCESSFUL) {
                        JSObject result = new JSObject();
                        result.put("downloadId", savedId);
                        call.resolve(result);
                        return;
                    }
                    // If Android has dropped the DownloadManager row but the exact
                    // verified APK is still present, keep using that completed file.
                    if (status < 0 && apkMatchesSha256(sha)) {
                        JSObject result = new JSObject();
                        result.put("downloadId", savedId);
                        call.resolve(result);
                        return;
                    }
                } catch (Exception staleDownloadError) {
                    // A stale/unqueryable DownloadManager record must not block a
                    // fresh retry. The saved request is cleared below before enqueue.
                } finally {
                    if (holder[0] != null) holder[0].close();
                }
            }
            clearSavedDownload(true);
            File destination = apkFile();
            if (destination == null) {
                call.reject("다운로드 저장 공간을 사용할 수 없습니다.");
                return;
            }
            DownloadManager manager = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
            boolean notificationsAllowed = Build.VERSION.SDK_INT < 33
                    || (androidx.core.content.ContextCompat.checkSelfPermission(
                            getContext(), android.Manifest.permission.POST_NOTIFICATIONS)
                    == android.content.pm.PackageManager.PERMISSION_GRANTED
                    && androidx.core.app.NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
            DownloadManager.Request request = new DownloadManager.Request(uri)
                    .setTitle("Music 업데이트")
                    .setDescription("최신 Music 앱을 다운로드하고 있습니다.")
                    .setMimeType("application/vnd.android.package-archive")
                    .setNotificationVisibility(notificationsAllowed
                            ? DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
                            : DownloadManager.Request.VISIBILITY_HIDDEN)
                    .setDestinationInExternalFilesDir(getContext(), Environment.DIRECTORY_DOWNLOADS, APK_NAME)
                    .setAllowedOverMetered(true)
                    .setAllowedOverRoaming(false);
            long id = manager.enqueue(request);
            boolean saved = prefs().edit().putLong(KEY_ID, id).putString(KEY_VERSION, version)
                    .putString(KEY_SHA256, sha).putString(KEY_URL, raw).commit();
            if (!saved) {
                manager.remove(id);
                call.reject("다운로드 정보를 안전하게 저장하지 못했습니다. 다시 시도해 주세요.");
                return;
            }
            JSObject result = new JSObject();
            result.put("downloadId", id);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("업데이트 다운로드를 시작하지 못했습니다.", error);
        }
    }

    @PluginMethod
    public void getDownloadStatus(PluginCall call) {
        long id = getLongArgument(call, "downloadId", -1L);
        long savedId = prefs().getLong(KEY_ID, -1L);
        if (id < 0 || id != savedId) {
            call.reject("다운로드 ID 불일치(requested=" + id + ", saved=" + savedId + ").");
            return;
        }
        DownloadManager manager = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
        Cursor[] holder = new Cursor[1];
        try {
            int status;
            try {
                status = downloadStatus(manager, id, holder);
            } catch (Exception queryError) {
                status = -1;
            }
            if (status < 0) {
                JSObject result = new JSObject();
                if (apkMatchesSha256(prefs().getString(KEY_SHA256, ""))) {
                    File apk = apkFile();
                    result.put("status", "successful");
                    result.put("bytesDownloaded", apk.length());
                    result.put("totalBytes", apk.length());
                } else {
                    // A partial or missing file is never accepted as complete.
                    result.put("status", "pending");
                    result.put("notFound", true);
                    result.put("bytesDownloaded", 0);
                    result.put("totalBytes", 0);
                }
                call.resolve(result);
                return;
            }
            Cursor cursor = holder[0];
            long done = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
            long total = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
            String label = status == DownloadManager.STATUS_SUCCESSFUL ? "successful"
                    : status == DownloadManager.STATUS_FAILED ? "failed"
                    : status == DownloadManager.STATUS_PAUSED ? "paused"
                    : status == DownloadManager.STATUS_RUNNING ? "running" : "pending";
            JSObject result = new JSObject();
            result.put("status", label);
            result.put("bytesDownloaded", done);
            result.put("totalBytes", total);
            if (status == DownloadManager.STATUS_FAILED) {
                result.put("reason", cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON)));
            }
            call.resolve(result);
        } catch (Exception error) {
            call.reject("다운로드 상태를 읽지 못했습니다.", error);
        } finally {
            if (holder[0] != null) holder[0].close();
        }
    }

    @PluginMethod
    public void clearDownload(PluginCall call) {
        long id = getLongArgument(call, "downloadId", -1L);
        if (id >= 0 && id != prefs().getLong(KEY_ID, -1L)) {
            call.reject("저장된 업데이트와 일치하지 않는 다운로드 ID입니다.");
            return;
        }
        clearSavedDownload(true);
        call.resolve();
    }

    @PluginMethod
    public synchronized void installUpdate(PluginCall call) {
        long id = getLongArgument(call, "downloadId", -1L);
        String expected = call.getString("sha256", "").toLowerCase(Locale.US);
        if (id < 0 || id != prefs().getLong(KEY_ID, -1L)
                || !Pattern.matches("[a-f0-9]{64}", expected)
                || !expected.equals(prefs().getString(KEY_SHA256, ""))) {
            call.reject("업데이트 검증 정보가 저장된 다운로드와 일치하지 않습니다.");
            return;
        }
        String currentInstallStatus = prefs().getString(KEY_INSTALL_STATUS, "none");
        if ("committing".equals(currentInstallStatus)
                || "pending_user_action".equals(currentInstallStatus)) {
            call.reject("이미 진행 중인 Android 설치 요청이 있습니다. 기존 설치 화면을 먼저 확인해 주세요.");
            return;
        }

        DownloadManager manager = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
        Cursor[] holder = new Cursor[1];
        try {
            int status;
            try {
                status = downloadStatus(manager, id, holder);
            } catch (Exception queryError) {
                status = -1;
            }
            if (status != DownloadManager.STATUS_SUCCESSFUL && !apkMatchesSha256(expected)) {
                call.reject("다운로드가 아직 완료되지 않았거나 파일 검증에 실패했습니다.");
                return;
            }

            File apk = apkFile();
            if (apk == null || !apk.isFile() || apk.length() == 0) {
                call.reject("다운로드된 APK 파일을 찾을 수 없습니다.");
                return;
            }

            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            try (FileInputStream input = new FileInputStream(apk)) {
                byte[] buffer = new byte[8192];
                int count;
                while ((count = input.read(buffer)) > 0) digest.update(buffer, 0, count);
            }
            StringBuilder actual = new StringBuilder();
            for (byte value : digest.digest()) actual.append(String.format(Locale.US, "%02x", value & 0xff));
            if (!actual.toString().equals(expected)) {
                clearSavedDownload(true);
                call.reject("업데이트 파일 검증에 실패했습니다. 다시 다운로드해 주세요.");
                return;
            }

            PackageInfo archive = getContext().getPackageManager().getPackageArchiveInfo(apk.getAbsolutePath(), 0);
            if (archive == null || !getContext().getPackageName().equals(archive.packageName)) {
                call.reject("업데이트 APK의 앱 식별 정보가 현재 Music 앱과 일치하지 않습니다.");
                return;
            }

            String expectedVersion = prefs().getString(KEY_VERSION, "");
            if (expectedVersion.isEmpty() || !expectedVersion.equals(archive.versionName)) {
                call.reject("업데이트 APK의 버전 정보가 다운로드한 릴리스와 일치하지 않습니다.");
                return;
            }
            PackageInfo installed = getContext().getPackageManager()
                    .getPackageInfo(getContext().getPackageName(), 0);
            long archiveVersionCode = Build.VERSION.SDK_INT >= 28
                    ? archive.getLongVersionCode() : archive.versionCode;
            long installedVersionCode = Build.VERSION.SDK_INT >= 28
                    ? installed.getLongVersionCode() : installed.versionCode;
            if (archiveVersionCode <= installedVersionCode) {
                call.reject("설치된 버전보다 높지 않은 업데이트 파일은 설치할 수 없습니다.");
                return;
            }

            if (Build.VERSION.SDK_INT >= 26
                    && !getContext().getPackageManager().canRequestPackageInstalls()) {
                boolean permissionStateSaved = prefs().edit()
                        .putString(KEY_INSTALL_STATUS, "permission_required")
                        .putString(KEY_INSTALL_VERSION, expectedVersion)
                        .putString(KEY_INSTALL_SHA256, expected)
                        .putString(KEY_INSTALL_MESSAGE, "UNKNOWN_SOURCE_PERMISSION_REQUIRED")
                        .remove(KEY_CONFIRMATION_URI)
                        .putBoolean(KEY_CONFIRMATION_LAUNCHED, false)
                        .commit();
                if (!permissionStateSaved) {
                    call.reject("설치 권한 상태를 저장하지 못했습니다. 다시 시도해 주세요.");
                    return;
                }
                Intent settings = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getContext().getPackageName()));
                getActivity().startActivity(settings);
                JSObject result = new JSObject();
                result.put("permissionRequired", true);
                call.resolve(result);
                return;
            }

            // Use PackageInstaller sessions. ACTION_VIEW/ACTION_INSTALL_PACKAGE are
            // deprecated or generic intent routes and can show an unrelated app chooser.
            // A fresh session is created for every retry, including after the user cancels.
            PackageInstaller installer = getContext().getPackageManager().getPackageInstaller();
            PackageInstaller.SessionParams params =
                    new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
            params.setSize(apk.length());
            if (Build.VERSION.SDK_INT >= 31) {
                params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED);
            }
            int sessionId = installer.createSession(params);
            PackageInstaller.Session session = null;
            try {
                session = installer.openSession(sessionId);
                try (FileInputStream input = new FileInputStream(apk);
                     OutputStream output = session.openWrite("base.apk", 0, apk.length())) {
                    byte[] buffer = new byte[64 * 1024];
                    int count;
                    while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
                    session.fsync(output);
                }

                Intent callback = new Intent(getContext(), MusicInstallStatusReceiver.class);
                callback.setAction(getContext().getPackageName() + ".MUSIC_INSTALL_STATUS");
                int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
                if (Build.VERSION.SDK_INT >= 31) pendingFlags |= PendingIntent.FLAG_MUTABLE;
                PendingIntent statusIntent = PendingIntent.getBroadcast(
                        getContext(), sessionId, callback, pendingFlags);
                boolean installStateSaved = prefs().edit()
                        .putString(KEY_INSTALL_STATUS, "committing")
                        .putInt(KEY_INSTALL_SESSION, sessionId)
                        .putString(KEY_INSTALL_VERSION, prefs().getString(KEY_VERSION, ""))
                        .putString(KEY_INSTALL_SHA256, expected)
                        .putString(KEY_INSTALL_MESSAGE, "")
                        .remove(KEY_CONFIRMATION_URI)
                        .putBoolean(KEY_CONFIRMATION_LAUNCHED, false)
                        .commit();
                if (!installStateSaved) {
                    throw new IllegalStateException("Could not persist the installer session state");
                }
                session.commit(statusIntent.getIntentSender());

                JSObject result = new JSObject();
                result.put("permissionRequired", false);
                result.put("installerSessionId", sessionId);
                call.resolve(result);
            } catch (Exception installError) {
                try {
                    if (session != null) session.abandon();
                    else installer.abandonSession(sessionId);
                } catch (Exception ignored) { }
                prefs().edit()
                        .putString(KEY_INSTALL_STATUS, "failure")
                        .putString(KEY_INSTALL_MESSAGE, installError.getClass().getSimpleName())
                        .remove(KEY_CONFIRMATION_URI)
                        .putBoolean(KEY_CONFIRMATION_LAUNCHED, false)
                        .commit();
                throw installError;
            } finally {
                if (session != null) { try { session.close(); } catch (Exception ignored) { } }
            }
        } catch (Exception error) {
            call.reject("Android 패키지 설치를 시작하지 못했습니다.", error);
        } finally {
            if (holder[0] != null) holder[0].close();
        }
    }
}