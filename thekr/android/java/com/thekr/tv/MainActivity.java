package com.thekr.tv;

import android.annotation.TargetApi;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;
import android.graphics.Color;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Shows the Thekr TV screen (the same web app as on LG) full screen from files inside the APK. */
public class MainActivity extends Activity {
  /** Below this the screen cannot be drawn (no CSS variables or modern JavaScript). */
  private static final int OLDEST_ENGINE = 51;

  private WebView web;

  @Override
  protected void onCreate(Bundle saved) {
    super.onCreate(saved);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    try {
      web = new WebView(this);
    } catch (RuntimeException e) { // boxes shipped without a working WebView
      message("لا يعمل عارض الويب (Android System WebView) على هذا الجهاز.");
      return;
    }
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setAllowFileAccess(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setUseWideViewPort(true);
    s.setLoadWithOverviewMode(true);
    s.setTextZoom(100); // the box's font size setting must not break the layout
    web.setBackgroundColor(Color.BLACK);
    web.setVerticalScrollBarEnabled(false);
    web.setHorizontalScrollBarEnabled(false);
    web.setWebViewClient(new Client());
    setContentView(web);
    web.requestFocus();

    int engine = engineVersion(s.getUserAgentString());
    if (engine > 0 && engine < OLDEST_ENGINE) {
      message("عارض الويب في هذا الجهاز قديم (الإصدار " + engine + "). حدّث Android System WebView من متجر التطبيقات ثم افتح ذكر من جديد.");
      return;
    }
    web.loadUrl("file:///android_asset/www/index.html");
  }

  private static int engineVersion(String userAgent) {
    Matcher m = Pattern.compile("Chrome/(\\d+)").matcher(userAgent);
    return m.find() ? Integer.parseInt(m.group(1)) : 0;
  }

  private void message(String text) {
    new AlertDialog.Builder(this).setMessage(text).setCancelable(false)
        .setPositiveButton("إغلاق", (d, which) -> finish()).show();
  }

  @Override
  public void onWindowFocusChanged(boolean focused) {
    super.onWindowFocusChanged(focused);
    if (focused) {
      getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
          | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
          | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
          | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }
  }

  /** Back closes the Thekr menu first; on the main screen it asks before leaving. */
  @Override
  public boolean onKeyDown(int code, KeyEvent event) {
    if (code != KeyEvent.KEYCODE_BACK || web == null) return super.onKeyDown(code, event);
    if (event.getRepeatCount() == 0) {
      web.evaluateJavascript("!!(window.__thekr && __thekr.back())", handled -> {
        if (!"true".equals(handled) && !isFinishing()) confirmExit();
      });
    }
    return true;
  }

  private void confirmExit() {
    new AlertDialog.Builder(this).setMessage("هل تريد الخروج من ذكر؟")
        .setPositiveButton("خروج", (d, which) -> finish())
        .setNegativeButton("البقاء", null)
        .show().getButton(DialogInterface.BUTTON_NEGATIVE).requestFocus();
  }

  @Override
  protected void onDestroy() {
    if (web != null) web.destroy();
    super.onDestroy();
  }

  private class Client extends WebViewClient {
    /** Low memory can end the page's process; start the screen again instead of crashing. */
    @TargetApi(26)
    @Override
    public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
      recreate();
      return true;
    }
  }
}
