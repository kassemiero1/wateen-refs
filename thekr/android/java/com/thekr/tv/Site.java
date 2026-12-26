package com.thekr.tv;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Which copy of the Thekr pages runs: the one inside the APK, or a newer one from an online update
 * in files/web/&lt;code&gt;/. A new copy starts on trial: unless the page reports that it works, the
 * copy before it comes back and the failed one is never tried again.
 */
class Site {
  private static final int MAX_TRIAL_STARTS = 2;

  private final Context context;
  private final SharedPreferences state;
  private final int builtInCode;
  private final String builtInVersion;

  Site(Context context) {
    this.context = context;
    state = context.getSharedPreferences("site", Context.MODE_PRIVATE);
    try (InputStream in = context.getAssets().open("www/build.json")) {
      JSONObject build = new JSONObject(Files.text(in));
      builtInCode = build.getInt("code");
      builtInVersion = build.getString("version");
    } catch (IOException | JSONException e) {
      throw new IllegalStateException("broken APK", e);
    }
    // A newer APK, or files that went missing: use the copy inside the APK.
    if (code() != builtInCode && (code() < builtInCode || !new File(folder(code()), "index.html").exists())) useBuiltIn();
    int waiting = state.getInt("nextCode", 0);
    if (waiting != 0 && waiting <= code()) dropNext();
  }

  File folder(int code) { return new File(new File(context.getFilesDir(), "web"), String.valueOf(code)); }

  int code() { return state.getInt("code", builtInCode); }
  String version() { return code() == builtInCode ? builtInVersion : state.getString("version", "?"); }
  int nextCode() { return state.getInt("nextCode", 0); }
  boolean onTrial() { return state.getBoolean("trial", false); }
  /** The last copy that failed on this box. */
  int failedCode() { return state.getInt("failed", 0); }
  String nextVersion() { return state.getString("nextVersion", null); }
  long nextSince() { return state.getLong("nextSince", 0); }

  String url() {
    return code() == builtInCode ? "file:///android_asset/www/index.html" : "file://" + new File(folder(code()), "index.html").getPath();
  }

  /** Opens a page file such as "phone/phone.html" from the copy in use. */
  InputStream open(String path) throws IOException {
    if (code() == builtInCode) return context.getAssets().open("www/" + path);
    File root = folder(code()).getCanonicalFile();
    File file = new File(root, path).getCanonicalFile();
    if (!file.getPath().startsWith(root.getPath() + File.separator) || !file.isFile()) throw new FileNotFoundException(path);
    return new FileInputStream(file);
  }

  /** A checked copy is in place; it starts at the next good moment. */
  void setNext(int code, String version) {
    state.edit().putInt("nextCode", code).putString("nextVersion", version).putLong("nextSince", System.currentTimeMillis()).commit();
  }

  private void dropNext() { state.edit().remove("nextCode").remove("nextVersion").remove("nextSince").commit(); }

  /** Moves to the waiting copy, on trial. commit() so that a power cut cannot lose the trial mark. */
  boolean switchToNext() {
    int next = nextCode();
    if (next == 0 || onTrial()) return false;
    state.edit().putInt("oldCode", code()).putString("oldVersion", version())
        .putInt("code", next).putString("version", nextVersion()).putBoolean("trial", true).putInt("starts", 0)
        .remove("nextCode").remove("nextVersion").remove("nextSince").commit();
    return true;
  }

  /** Counts a start; false when the copy on trial has had its chances (it crashed or the box restarted). */
  boolean mayStart() {
    if (!onTrial()) return true;
    int starts = state.getInt("starts", 0) + 1;
    state.edit().putInt("starts", starts).commit();
    return starts <= MAX_TRIAL_STARTS;
  }

  void worked() {
    if (!onTrial()) return;
    state.edit().putBoolean("trial", false).remove("oldCode").remove("oldVersion").commit();
    File[] copies = new File(context.getFilesDir(), "web").listFiles();
    if (copies != null) for (File f : copies) {
      if (!f.getName().equals(String.valueOf(code())) && !f.getName().equals(String.valueOf(nextCode()))) Files.delete(f);
    }
  }

  /** Back to the copy that ran before the trial. */
  void goBack() {
    int failed = code();
    int old = state.getInt("oldCode", builtInCode);
    SharedPreferences.Editor e = state.edit().putInt("failed", failed).putBoolean("trial", false).remove("oldCode").remove("oldVersion");
    if (old > builtInCode && new File(folder(old), "index.html").exists()) e.putInt("code", old).putString("version", state.getString("oldVersion", "?"));
    else e.remove("code").remove("version");
    e.commit();
    Files.delete(folder(failed));
  }

  private void useBuiltIn() { state.edit().remove("code").remove("version").putBoolean("trial", false).commit(); }
}
