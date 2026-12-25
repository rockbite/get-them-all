package com.rockbite.getthemout;

import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebView;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

/**
 * Full-screen game shell: edge-to-edge, sticky immersive, drawn into the cutout, screen kept on.
 * Safe-area and keyboard insets (physical px) are dispatched to JS as
 * `rockbite-safe-area-change` and `rockbite-keyboard-inset-change`; see
 * src/platform/native/NativeViewport.ts.
 */
public class MainActivity extends BridgeActivity {
    private static final String KEYBOARD_INSET_EVENT_PREFIX =
        "window.dispatchEvent(new CustomEvent('rockbite-keyboard-inset-change',{detail:{height:";
    private static final String SAFE_AREA_EVENT_PREFIX =
        "window.dispatchEvent(new CustomEvent('rockbite-safe-area-change',{detail:{top:";
    private static final String EVENT_SUFFIX = "}}));";

    private int keyboardInsetPx = 0;
    private int safeTopPx = 0;
    private int safeRightPx = 0;
    private int safeBottomPx = 0;
    private int safeLeftPx = 0;
    private int lastKeyboardInsetPx = -1;
    private String lastSafeArea = "";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Register local plugins here, before super.onCreate().
        super.onCreate(savedInstanceState);
        configureGameWindow();
        enterImmersiveMode();
        scheduleImmersiveMode();
        // Insets arrive before the page has listeners; resend the latest values on every page load.
        bridge.addWebViewListener(new WebViewListener() {
            @Override
            public void onPageLoaded(WebView webView) {
                lastKeyboardInsetPx = -1;
                lastSafeArea = "";
                dispatchInsets();
            }
        });
    }

    @Override
    public void onResume() {
        super.onResume();
        configureGameWindow();
        scheduleImmersiveMode();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            configureGameWindow();
            scheduleImmersiveMode();
        }
    }

    private void configureGameWindow() {
        int background = ContextCompat.getColor(this, R.color.boot_background);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_NOTHING);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().getDecorView().setBackgroundColor(background);
        if (bridge != null && bridge.getWebView() != null) {
            bridge.getWebView().setBackgroundColor(background);
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams attributes = getWindow().getAttributes();
            attributes.layoutInDisplayCutoutMode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(attributes);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            getWindow().setStatusBarContrastEnforced(false);
            getWindow().setNavigationBarContrastEnforced(false);
        }

        View decorView = getWindow().getDecorView();
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), decorView);
        controller.setAppearanceLightStatusBars(false);
        controller.setAppearanceLightNavigationBars(false);
        decorView.setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
        );
        installWindowInsetListener(decorView);
    }

    private void scheduleImmersiveMode() {
        if (bridge == null || bridge.getWebView() == null) {
            getWindow().getDecorView().post(this::enterImmersiveMode);
            return;
        }
        bridge.getWebView().postDelayed(this::enterImmersiveMode, 250);
    }

    private void enterImmersiveMode() {
        View decorView = getWindow().getDecorView();
        decorView.setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
        );
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), decorView);
        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        controller.hide(WindowInsetsCompat.Type.systemBars());
    }

    private void installWindowInsetListener(View decorView) {
        ViewCompat.setOnApplyWindowInsetsListener(decorView, (view, insets) -> {
            // Ignore visibility: hidden bars still reappear on swipe, so content stays clear of them.
            Insets safe = insets.getInsetsIgnoringVisibility(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
            );
            safeTopPx = Math.max(0, safe.top);
            safeRightPx = Math.max(0, safe.right);
            safeBottomPx = Math.max(0, safe.bottom);
            safeLeftPx = Math.max(0, safe.left);
            keyboardInsetPx = insets.isVisible(WindowInsetsCompat.Type.ime())
                ? Math.max(0, insets.getInsets(WindowInsetsCompat.Type.ime()).bottom)
                : 0;
            dispatchInsets();
            return insets;
        });
        ViewCompat.requestApplyInsets(decorView);
    }

    private void dispatchInsets() {
        if (bridge == null || bridge.getWebView() == null) {
            return;
        }
        WebView webView = bridge.getWebView();
        String safeArea = safeTopPx + ",right:" + safeRightPx + ",bottom:" + safeBottomPx + ",left:" + safeLeftPx;
        if (!safeArea.equals(lastSafeArea)) {
            lastSafeArea = safeArea;
            String script = SAFE_AREA_EVENT_PREFIX + safeArea + EVENT_SUFFIX;
            webView.post(() -> webView.evaluateJavascript(script, null));
        }
        if (keyboardInsetPx != lastKeyboardInsetPx) {
            lastKeyboardInsetPx = keyboardInsetPx;
            String script = KEYBOARD_INSET_EVENT_PREFIX + keyboardInsetPx + EVENT_SUFFIX;
            webView.post(() -> webView.evaluateJavascript(script, null));
        }
    }
}
