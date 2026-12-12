package __PACKAGE__;

import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.regex.Pattern;

@CapacitorPlugin(name = "MusicUpdater")
public class MusicUpdaterPlugin extends Plugin {
    private static final String APK_NAME = "Music-update.apk";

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
    public void startDownload(PluginCall call) {
        try {
            String raw = call.getString("url");
            Uri uri = raw == null ? null : Uri.parse(raw);
            String path = uri == null ? "" : uri.getPath();
            if (uri == null || !"https".equalsIgnoreCase(uri.getScheme())
                    || !"github.com".equalsIgnoreCase(uri.getHost())
                    || path == null
                    || !path.startsWith("/kanghuijun000/Music/releases/download/")) {
                call.reject("허용되지 않은 업데이트 주소입니다.");
                return;
            }
            DownloadManager manager = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
            File folder = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            if (folder != null) {
                File old = new File(folder, APK_NAME);
                if (old.exists()) old.delete();
            }
            DownloadManager.Request request = new DownloadManager.Request(uri)
                    .setTitle("Music 업데이트")
                    .setDescription("최신 Music 앱을 다운로드하고 있습니다.")
                    .setMimeType("application/vnd.android.package-archive")
                    .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    .setDestinationInExternalFilesDir(getContext(), Environment.DIRECTORY_DOWNLOADS, APK_NAME)
                    .setAllowedOverMetered(true)
                    .setAllowedOverRoaming(false);
            long id = manager.enqueue(request);
            JSObject result = new JSObject();
            result.put("downloadId", id);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("업데이트 다운로드를 시작하지 못했습니다.", error);
        }
    }

    @PluginMethod
    public void getDownloadStatus(PluginCall call) {
        long id = call.getLong("downloadId", -1L);
        if (id < 0) {
            call.reject("잘못된 다운로드 ID입니다.");
            return;
        }
        DownloadManager manager = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
        Cursor cursor = null;
        try {
            cursor = manager.query(new DownloadManager.Query().setFilterById(id));
            if (cursor == null || !cursor.moveToFirst()) {
                call.reject("다운로드 정보를 찾을 수 없습니다.");
                return;
            }
            int status = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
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
            if (cursor != null) cursor.close();
        }
    }

    @PluginMethod
    public void installUpdate(PluginCall call) {
        long id = call.getLong("downloadId", -1L);
        String expected = call.getString("sha256", "");
        if (id < 0 || !Pattern.matches("(?i)[a-f0-9]{64}", expected)) {
            call.reject("업데이트 검증 정보가 올바르지 않습니다.");
            return;
        }
        DownloadManager manager = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
        Cursor cursor = null;
        try {
            cursor = manager.query(new DownloadManager.Query().setFilterById(id));
            if (cursor == null || !cursor.moveToFirst()
                    || cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
                    != DownloadManager.STATUS_SUCCESSFUL) {
                call.reject("다운로드가 아직 완료되지 않았습니다.");
                return;
            }
            File folder = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            File apk = folder == null ? null : new File(folder, APK_NAME);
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
            for (byte value : digest.digest()) {
                actual.append(String.format(Locale.US, "%02x", value & 0xff));
            }
            if (!actual.toString().equalsIgnoreCase(expected)) {
                apk.delete();
                call.reject("업데이트 파일 검증에 실패했습니다. 다시 다운로드해 주세요.");
                return;
            }
            if (Build.VERSION.SDK_INT >= 26
                    && !getContext().getPackageManager().canRequestPackageInstalls()) {
                Intent settings = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getContext().getPackageName()));
                getActivity().startActivity(settings);
                JSObject result = new JSObject();
                result.put("permissionRequired", true);
                call.resolve(result);
                return;
            }
            Uri contentUri = FileProvider.getUriForFile(getContext(),
                    getContext().getPackageName() + ".updater.fileprovider", apk);
            Intent install = new Intent(Intent.ACTION_VIEW);
            install.setDataAndType(contentUri, "application/vnd.android.package-archive");
            install.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(install);
            JSObject result = new JSObject();
            result.put("permissionRequired", false);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Android 설치 화면을 열지 못했습니다.", error);
        } finally {
            if (cursor != null) cursor.close();
        }
    }
}