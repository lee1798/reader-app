package com.gayan.liboo;

import android.Manifest;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.content.FileProvider;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;
import java.io.File;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONObject;

// Adds what a web page cannot do by itself: volume-button page turning, orientation lock and reading book folders.
public class MainActivity extends BridgeActivity {
    private volatile boolean volumeTurnsPages = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getBridge().getWebView().addJavascriptInterface(new Device(), "LibooNative");
        // If Android stops the page to free memory, start the screen again instead of closing the app.
        getBridge().addWebViewListener(new WebViewListener() {
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                recreate();
                return true;
            }
        });
        // The phone's back button goes back one screen. On the first screen it puts the app
        // in the background without closing it, so an import that is running carries on.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView web = getBridge().getWebView();
                if (web.canGoBack()) web.goBack();
                else moveTaskToBack(true);
            }
        });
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
        public void share(String text) {
            Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
            runOnUiThread(() -> {
                try {
                    startActivity(Intent.createChooser(send, "Share"));
                } catch (Exception e) {          // for example, far too much text to hand over
                    android.widget.Toast.makeText(MainActivity.this, "Could not share this.", android.widget.Toast.LENGTH_SHORT).show();
                }
            });
        }

        // Offers a book file to other apps. They get read access to this one file only.
        @JavascriptInterface
        public boolean shareFile(String path) {
            try {
                File file = new File(path).getCanonicalFile();
                String name = file.getName().toLowerCase();
                if (!file.isFile() || !file.getPath().startsWith("/storage/") || !name.matches(".*\\.(epub|mobi|azw|azw3|pdf|txt|html|htm)")) return false;
                Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fileprovider", file);
                String type = name.endsWith(".pdf") ? "application/pdf" : name.endsWith(".epub") ? "application/epub+zip"
                        : name.endsWith(".mobi") || name.endsWith(".azw") || name.endsWith(".azw3") ? "application/x-mobipocket-ebook"
                        : name.endsWith(".txt") ? "text/plain" : "text/html";
                Intent send = new Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri)
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                send.setClipData(ClipData.newRawUri(file.getName(), uri));
                runOnUiThread(() -> startActivity(Intent.createChooser(send, "Share book").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)));
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        // Saves a text file into the Downloads folder.
        @JavascriptInterface
        public boolean saveText(String name, String text) {
            if (Build.VERSION.SDK_INT < 29) return false;
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            values.put(MediaStore.MediaColumns.MIME_TYPE, "text/plain");
            try {
                Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                    out.write(text.getBytes(StandardCharsets.UTF_8));
                }
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        // -1 hands brightness back to the phone.
        @JavascriptInterface
        public void setBrightness(float value) {
            runOnUiThread(() -> {
                WindowManager.LayoutParams window = getWindow().getAttributes();
                window.screenBrightness = value < 0 ? -1f : Math.max(0.02f, Math.min(1f, value));
                getWindow().setAttributes(window);
            });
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
                    try {
                        startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION));
                    } catch (Exception ignored) { }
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
