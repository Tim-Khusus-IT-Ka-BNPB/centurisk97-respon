package id.go.bnpb.respon;

import android.Manifest;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;

// Replaces the one Bubblewrap makes (pnpm android:project copies it in). Android 13 and later ask the app itself
// for notifications, once, before the site opens: Chrome's own ask from inside the app is a background start
// that Android 15 blocks, so warnings came as Chrome's, and nothing came where Chrome's are off.
public class LauncherActivity extends com.google.androidbrowserhelper.trusted.LauncherActivity {
    private static final int ASK = 1;
    private static final String ASKED = "notificationsAsked";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
    }

    @Override
    protected boolean shouldLaunchImmediately() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true;
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED)
            return true;
        SharedPreferences kept = getPreferences(MODE_PRIVATE);
        if (kept.getBoolean(ASKED, false)) return true;
        kept.edit().putBoolean(ASKED, true).apply();
        requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, ASK);
        return false;
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == ASK) launchTwa();
    }
}
