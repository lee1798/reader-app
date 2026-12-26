package com.gayan.liboo;

import android.content.pm.ActivityInfo;
import android.os.Bundle;
import android.view.KeyEvent;
import android.webkit.JavascriptInterface;
import com.getcapacitor.BridgeActivity;

// Adds what a web page cannot do by itself: volume-button page turning and orientation lock.
public class MainActivity extends BridgeActivity {
    private volatile boolean volumeTurnsPages = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getBridge().getWebView().addJavascriptInterface(new Device(), "LibooNative");
    }

    private class Device {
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
