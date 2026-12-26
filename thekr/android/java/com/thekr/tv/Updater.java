package com.thekr.tv;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.Signature;
import java.security.cert.Certificate;
import java.security.cert.CertificateFactory;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManagerFactory;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Looks for updates online. update.json holds a signed text that names the files and their
 * SHA-256; nothing is used unless the signature matches the certificate built into this app.
 * Page updates are fetched here and started later by the page (see Site). An update of the app
 * itself is only announced: Android wants somebody to press Install.
 * Written by publish.mjs.
 */
class Updater {
  private static final long FIRST_CHECK = 2 * 60 * 1000;
  private static final long NEXT_CHECK = 6 * 60 * 60 * 1000;
  private static final long RETRY = 30 * 60 * 1000;
  private static final long MAX_FILE = 60L * 1024 * 1024;

  private final Context context;
  private final Site site;
  private final SharedPreferences state;
  private final Handler clock = new Handler(Looper.getMainLooper());
  private final ExecutorService worker = Executors.newSingleThreadExecutor();
  private final Runnable timer = this::check;
  private volatile boolean busy;
  private volatile String error = "";
  private volatile JSONObject app; // a newer APK, if one was announced

  Updater(Context context, Site site) {
    this.context = context;
    this.site = site;
    state = context.getSharedPreferences("updates", Context.MODE_PRIVATE);
  }

  void start() { clock.postDelayed(timer, FIRST_CHECK); }

  void stop() {
    clock.removeCallbacks(timer);
    worker.shutdownNow();
  }

  void check() {
    if (busy || worker.isShutdown()) return;
    busy = true;
    clock.removeCallbacks(timer);
    worker.execute(() -> {
      try {
        look();
        error = "";
        state.edit().putLong("checked", System.currentTimeMillis()).apply();
      } catch (IOException | GeneralSecurityException | JSONException | RuntimeException e) {
        error = e.getClass().getSimpleName() + ": " + e.getMessage();
      }
      busy = false;
      clock.postDelayed(timer, error.isEmpty() ? NEXT_CHECK : RETRY);
    });
  }

  private void look() throws IOException, GeneralSecurityException, JSONException {
    JSONObject update = signedUpdate();

    // Lets a signed update move later ones to another address.
    if (update.has("source")) state.edit().putString("source", update.getString("source")).apply();

    JSONObject newApp = update.optJSONObject("app");
    app = newApp != null && newApp.getInt("code") > appCode() ? newApp : null;

    JSONObject page = update.getJSONObject("page");
    int code = page.getInt("code");
    if (code <= site.code() || code <= site.nextCode() || code == site.failedCode()) return;
    if (page.getInt("needsApp") > appCode()) return;
    File zip = new File(context.getCacheDir(), "page.zip");
    File fresh = new File(context.getFilesDir(), "web/new");
    try {
      download(page, zip);
      Files.delete(fresh);
      fresh.mkdirs();
      try (InputStream in = new FileInputStream(zip)) { Files.unzip(in, fresh, MAX_FILE); }
      if (!new File(fresh, "index.html").exists()) throw new IOException("no page in update");
      Files.delete(site.folder(code));
      if (!fresh.renameTo(site.folder(code))) throw new IOException("rename failed");
      site.setNext(code, page.getString("version"));
    } finally {
      zip.delete();
      Files.delete(fresh);
    }
  }

  /** From the first address that has a genuine one. */
  private JSONObject signedUpdate() throws IOException, GeneralSecurityException, JSONException {
    List<String> addresses = new ArrayList<>(Arrays.asList(context.getResources().getStringArray(R.array.update_addresses)));
    String moved = state.getString("source", null);
    if (moved != null) addresses.add(0, moved);
    Exception first = null;
    for (String address : addresses) {
      try (InputStream in = open(address)) {
        JSONObject signed = new JSONObject(Files.text(in));
        byte[] text = Base64.decode(signed.getString("text"), Base64.DEFAULT);
        Signature check = Signature.getInstance("SHA256withRSA");
        check.initVerify(asset("update-cert.der").getPublicKey());
        check.update(text);
        if (!check.verify(Base64.decode(signed.getString("signature"), Base64.DEFAULT))) throw new GeneralSecurityException("bad signature");
        return new JSONObject(new String(text, Files.UTF8));
      } catch (IOException | GeneralSecurityException | JSONException | RuntimeException e) {
        if (first == null) first = e;
      }
    }
    throw new IOException(String.valueOf(first), first);
  }

  private int appCode() {
    try {
      return context.getPackageManager().getPackageInfo(context.getPackageName(), 0).versionCode;
    } catch (PackageManager.NameNotFoundException e) {
      throw new IllegalStateException(e);
    }
  }

  private void download(JSONObject file, File target) throws IOException, GeneralSecurityException, JSONException {
    try (InputStream in = open(file.getString("url")); OutputStream out = new FileOutputStream(target)) { Files.copy(in, out, MAX_FILE); }
    MessageDigest sha = MessageDigest.getInstance("SHA-256");
    try (InputStream in = new FileInputStream(target)) {
      byte[] buf = new byte[16 * 1024];
      for (int n; (n = in.read(buf)) > 0; ) sha.update(buf, 0, n);
    }
    if (!Host.hex(sha.digest(), 32).equals(file.getString("sha256"))) throw new IOException("damaged download");
  }

  private InputStream open(String url) throws IOException, GeneralSecurityException {
    HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
    if (c instanceof HttpsURLConnection) ((HttpsURLConnection) c).setSSLSocketFactory(trust());
    c.setConnectTimeout(20000);
    c.setReadTimeout(30000);
    c.setUseCaches(false);
    if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
    return c.getInputStream();
  }

  /** Current root certificates from the APK: old boxes lack the newer ones. */
  private SSLSocketFactory trust() throws IOException, GeneralSecurityException {
    KeyStore roots = KeyStore.getInstance(KeyStore.getDefaultType());
    roots.load(null, null);
    int i = 0;
    try (InputStream in = context.getAssets().open("roots.pem")) {
      for (Certificate c : CertificateFactory.getInstance("X.509").generateCertificates(in)) roots.setCertificateEntry("r" + i++, c);
    }
    TrustManagerFactory trust = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
    trust.init(roots);
    SSLContext ssl = SSLContext.getInstance("TLS");
    ssl.init(null, trust.getTrustManagers(), null);
    return ssl.getSocketFactory();
  }

  private Certificate asset(String name) throws IOException, GeneralSecurityException {
    try (InputStream in = context.getAssets().open(name)) { return CertificateFactory.getInstance("X.509").generateCertificate(in); }
  }

  /** For the Thekr menu. */
  String status() {
    JSONObject out = new JSONObject();
    try {
      out.put("version", site.version()).put("busy", busy).put("error", error).put("checked", state.getLong("checked", 0))
          .put("trial", site.onTrial()).put("failed", site.failedCode() != 0);
      if (site.nextCode() != 0) out.put("next", site.nextVersion()).put("nextSince", site.nextSince());
      if (app != null) out.put("app", app.getString("version"));
    } catch (JSONException e) { /* plain values */ }
    return out.toString();
  }

  /** Downloads the new app and opens Android's own install question. */
  void installApp() {
    JSONObject wanted = app;
    if (wanted == null || busy || worker.isShutdown()) return;
    busy = true;
    worker.execute(() -> {
      File apk = new File(context.getCacheDir(), "app.apk");
      try {
        download(wanted, apk);
        PackageInstaller installer = context.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        p.setAppPackageName(context.getPackageName());
        try (PackageInstaller.Session session = installer.openSession(installer.createSession(p))) {
          try (InputStream in = new FileInputStream(apk); OutputStream out = session.openWrite("app", 0, apk.length())) {
            Files.copy(in, out, MAX_FILE);
            session.fsync(out);
          }
          Intent answer = new Intent(context, MainActivity.class).setAction(MainActivity.INSTALL_ANSWER);
          int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
          session.commit(PendingIntent.getActivity(context, 1, answer, flags).getIntentSender());
        }
        error = "";
      } catch (IOException | GeneralSecurityException | JSONException | RuntimeException e) {
        error = e.getClass().getSimpleName() + ": " + e.getMessage();
      }
      apk.delete();
      busy = false;
    });
  }
}
