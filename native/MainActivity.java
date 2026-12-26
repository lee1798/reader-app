package com.gayan.liboo;

import android.Manifest;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import android.os.Bundle;
import android.view.KeyEvent;
import android.webkit.JavascriptInterface;
import com.getcapacitor.BridgeActivity;
import java.io.File;
import org.json.JSONArray;
import org.json.JSONObject;

// Adds what a web page cannot do by itself: volume-button page turning, orientation lock and reading book folders.
public class MainActivity extends BridgeActivity {
    private volatile boolean volumeTurnsPages = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getBridge().getWebView().addJavascriptInterface(new Device(), "LibooNative");
    }

    private boolean canReadFiles() {
        if (Build.VERSION.SDK_INT >= 30) return Environment.isExternalStorageManager();
        return checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
    }

    private static JSONObject place(String name, File folder) throws org.json.JSONException {
        return new JSONObject().put("name", name).put("path", folder.getAbsolutePath());
    }

    private class Device {
        @JavascriptInterface
        public void updateWidget(String title, int percent) {
            LibooWidget.save(MainActivity.this, title, percent);
        }

        // True once after the home screen widget was tapped.
        @JavascriptInterface
        public boolean takeWidgetOpen() {
            boolean wanted = getIntent().getBooleanExtra("openBook", false);
            getIntent().removeExtra("openBook");
            return wanted;
        }

        @JavascriptInterface
        public boolean hasFileAccess() {
            return canReadFiles();
        }

        @JavascriptInterface
        public void requestFileAccess() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT < 30) {
                    requestPermissions(new String[] { Manifest.permission.READ_EXTERNAL_STORAGE }, 7);
                    return;
                }
                try {
                    startActivity(new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:" + getPackageName())));
                } catch (Exception e) {
                    startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION));
                }
            });
        }

        @JavascriptInterface
        public String roots() {
            JSONArray places = new JSONArray();
            try {
                places.put(place("Downloads", Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)));
                places.put(place("Documents", Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS)));
                places.put(place("Internal", Environment.getExternalStorageDirectory()));
                File[] own = getExternalFilesDirs(null);
                for (int i = 1; i < own.length; i++) {
                    if (own[i] == null) continue;
                    String path = own[i].getAbsolutePath();
                    int cut = path.indexOf("/Android/");
                    if (cut > 0) places.put(place("SD card", new File(path.substring(0, cut))));
                }
            } catch (org.json.JSONException ignored) { }
            return places.toString();
        }

        @JavascriptInterface
        public String list(String path) {
            JSONArray result = new JSONArray();
            try {
                File folder = new File(path).getCanonicalFile();
                if (!canReadFiles() || !folder.getPath().startsWith("/storage/")) return "[]";
                File[] children = folder.listFiles();
                if (children == null) return "[]";
                for (File child : children) {
                    result.put(new JSONObject().put("name", child.getName()).put("path", child.getAbsolutePath())
                            .put("dir", child.isDirectory()).put("size", child.length()));
                }
            } catch (Exception ignored) { }
            return result.toString();
        }

        @JavascriptInterface
        public void setVolumeKeys(boolean on) {
            volumeTurnsPages = on;
        }

        @JavascriptInterface
        public void setOrientation(String value) {
            final int mode = "portrait".equals(value) ? ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
                    : "landscape".equals(value) ? ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
                    : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED;
            runOnUiThread(() -> setRequestedOrientation(mode));
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (intent.getBooleanExtra("openBook", false)) {
            getBridge().getWebView().evaluateJavascript("window.libooOpen && window.libooOpen()", null);
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int code = event.getKeyCode();
        boolean volume = code == KeyEvent.KEYCODE_VOLUME_UP || code == KeyEvent.KEYCODE_VOLUME_DOWN;
        if (!volumeTurnsPages || !volume) return super.dispatchKeyEvent(event);
        if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
            int direction = code == KeyEvent.KEYCODE_VOLUME_UP ? -1 : 1;
            getBridge().getWebView().evaluateJavascript("window.libooKey && window.libooKey(" + direction + ")", null);
        }
        return true;
    }
}
