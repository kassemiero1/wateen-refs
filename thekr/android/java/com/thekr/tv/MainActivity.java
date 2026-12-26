package com.thekr.tv;

import android.annotation.TargetApi;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Shows the Thekr TV screen (the same web app as on LG) full screen, offline, from the files that Site chooses. */
public class MainActivity extends Activity {
  /** Below this the screen cannot be drawn (no CSS variables or modern JavaScript). */
  private static final int OLDEST_ENGINE = 51;

  /** Android's reply about installing a new version of this app (Updater.installApp). */
  static final String INSTALL_ANSWER = "com.thekr.tv.INSTALL_ANSWER";
  /** A page on trial that has not reported in after this long is taken back. */
  private static final long TRIAL_MILLIS = 5 * 60 * 1000;

  private final Handler clock = new Handler(Looper.getMainLooper());
  private final Runnable trialOver = this::goBack;
  private WebView web;
  private HttpServer http;
  private Site site;
  private Updater updater;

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
    site = new Site(this);
    updater = new Updater(this, site);
    http = new HttpServer(site, (id, type) -> runOnUiThread(() -> {
      if (http != null) web.evaluateJavascript("window.__thekrHttp && __thekrHttp(" + id + ",'" + type + "')", null);
    }));
    web.addJavascriptInterface(new Host(this, http, site, updater, String.valueOf(engine)), "ThekrHost");
    site.switchToNext(); // the box has just started: a good moment for a waiting update
    load(false);
    updater.start();
    offerAutoStart();
  }

  private void load(boolean wentBack) {
    if (!site.mayStart()) { site.goBack(); wentBack = true; }
    clock.removeCallbacks(trialOver);
    if (site.onTrial()) clock.postDelayed(trialOver, TRIAL_MILLIS);
    // "back" makes the page restore the settings as they were before the update (main.ts).
    web.loadUrl(site.url() + (wentBack ? "?back=1" : ""));
  }

  private void goBack() {
    if (http == null || !site.onTrial()) return;
    site.goBack();
    load(true);
  }

  void startUpdate() { if (http != null && site.switchToNext()) load(false); }

  void pageWorks() {
    clock.removeCallbacks(trialOver);
    site.worked();
  }

  @Override
  protected void onNewIntent(Intent intent) {
    super.onNewIntent(intent);
    if (!INSTALL_ANSWER.equals(intent.getAction())) return;
    if (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, -1) != PackageInstaller.STATUS_PENDING_USER_ACTION) return;
    Intent question = intent.getParcelableExtra(Intent.EXTRA_INTENT);
    if (question != null) startActivity(question);
  }

  /** Asks once; later it stays in the Thekr menu. */
  private void offerAutoStart() {
    SharedPreferences seen = getPreferences(MODE_PRIVATE);
    if (!BootReceiver.needsPermission(this) || seen.getBoolean("autoStartOffered", false)) return;
    seen.edit().putBoolean("autoStartOffered", true).apply();
    new AlertDialog.Builder(this)
        .setMessage("ليفتح ذكر وحده عند تشغيل الجهاز، اسمح له بالظهور فوق التطبيقات الأخرى.")
        .setPositiveButton("فتح الإعدادات", (d, which) -> openAutoStartSettings())
        .setNegativeButton("لاحقًا", null)
        .show().getButton(DialogInterface.BUTTON_POSITIVE).requestFocus();
  }

  void openAutoStartSettings() {
    Uri app = Uri.parse("package:" + getPackageName());
    // Some TV boxes leave out the exact page; then the app's own details page is the closest.
    for (String page : new String[] {Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Settings.ACTION_APPLICATION_DETAILS_SETTINGS}) {
      try {
        startActivity(new Intent(page, app));
        return;
      } catch (ActivityNotFoundException | SecurityException e) { /* try the next */ }
    }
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
    clock.removeCallbacksAndMessages(null);
    if (updater != null) updater.stop();
    if (http != null) http.close();
    http = null;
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
