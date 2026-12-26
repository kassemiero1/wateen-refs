package com.thekr.tv;

import android.os.Build;
import android.webkit.JavascriptInterface;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.SocketException;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Collections;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** What the page may ask of the device; the page sees it as window.ThekrHost (web/node/host.ts). */
class Host {
  private final MainActivity activity;
  private final HttpServer http;
  private final Site site;
  private final Updater updater;
  private final String engine;

  Host(MainActivity activity, HttpServer http, Site site, Updater updater, String engine) {
    this.site = site;
    this.updater = updater;
    this.activity = activity;
    this.http = http;
    this.engine = engine;
  }

  @JavascriptInterface public String listen(int port) { return http.listen(port); }
  @JavascriptInterface public String takeRequest(int id) { return http.takeRequest(id); }
  @JavascriptInterface public void head(int id, int status, String headers) { http.head(id, status, headers); }
  @JavascriptInterface public void write(int id, String text) { http.write(id, text); }
  @JavascriptInterface public void asset(int id, String path) { http.asset(id, path); }
  @JavascriptInterface public void end(int id) { http.end(id); }

  @JavascriptInterface
  public String addresses() {
    JSONArray out = new JSONArray();
    try {
      for (NetworkInterface net : Collections.list(NetworkInterface.getNetworkInterfaces())) {
        if (!net.isUp() || net.isLoopback()) continue;
        for (InetAddress a : Collections.list(net.getInetAddresses())) {
          if (a instanceof Inet4Address) out.put(new JSONObject().put("name", net.getName()).put("address", a.getHostAddress()));
        }
      }
    } catch (SocketException | JSONException | NullPointerException e) { /* no network */ }
    return out.toString();
  }

  @JavascriptInterface
  public String randomHex(int bytes) {
    byte[] b = new byte[bytes];
    new SecureRandom().nextBytes(b);
    return hex(b, bytes);
  }

  @JavascriptInterface
  public String sha256Hex(String text) throws GeneralSecurityException {
    return hex(MessageDigest.getInstance("SHA-256").digest(text.getBytes(Files.UTF8)), 32);
  }

  /** PBKDF2-HMAC-SHA256. Written out because Android only includes it from version 8. */
  @JavascriptInterface
  public String pbkdf2Hex(String password, String salt, int rounds, int bytes) throws GeneralSecurityException {
    Mac mac = Mac.getInstance("HmacSHA256");
    mac.init(new SecretKeySpec(password.getBytes(Files.UTF8), "HmacSHA256"));
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    for (int block = 1; out.size() < bytes; block++) {
      mac.update(salt.getBytes(Files.UTF8));
      byte[] u = mac.doFinal(new byte[] {(byte) (block >> 24), (byte) (block >> 16), (byte) (block >> 8), (byte) block});
      byte[] sum = u.clone();
      for (int i = 1; i < rounds; i++) {
        u = mac.doFinal(u);
        for (int k = 0; k < sum.length; k++) sum[k] ^= u[k];
      }
      out.write(sum, 0, sum.length);
    }
    return hex(out.toByteArray(), bytes);
  }

  static String hex(byte[] b, int count) {
    StringBuilder s = new StringBuilder();
    for (int i = 0; i < count; i++) s.append(Character.forDigit((b[i] >> 4) & 15, 16)).append(Character.forDigit(b[i] & 15, 16));
    return s.toString();
  }

  /** A plain file name inside the app's own folder. */
  private File file(String name) throws IOException {
    if (!name.matches("[a-z.]{1,40}") || name.startsWith(".")) throw new IOException("bad name");
    return new File(activity.getFilesDir(), name);
  }

  @JavascriptInterface
  public String readFile(String name) {
    try (InputStream in = new FileInputStream(file(name))) {
      return Files.text(in);
    } catch (IOException e) {
      return null;
    }
  }

  /** Writes beside the old file and swaps, so a power cut cannot leave half a file. Returns "" or an error. */
  @JavascriptInterface
  public String writeFile(String name, String text) {
    try {
      File target = file(name);
      File next = new File(target.getPath() + ".tmp");
      try (FileOutputStream out = new FileOutputStream(next)) {
        out.write(text.getBytes(Files.UTF8));
        out.getFD().sync();
      }
      return next.renameTo(target) ? "" : "rename failed";
    } catch (IOException e) {
      return String.valueOf(e.getMessage());
    }
  }

  @JavascriptInterface
  public boolean hasAsset(String path) {
    try (InputStream in = site.open(path)) {
      return true;
    } catch (IOException e) {
      return false;
    }
  }

  @JavascriptInterface
  public String device() {
    return Build.MODEL + " · Android " + Build.VERSION.RELEASE + " · WebView " + engine;
  }

  @JavascriptInterface public boolean autoStartNeedsPermission() { return BootReceiver.needsPermission(activity); }
  @JavascriptInterface public void openAutoStartSettings() { activity.runOnUiThread(activity::openAutoStartSettings); }

  @JavascriptInterface public String updateStatus() { return updater.status(); }
  @JavascriptInterface public void checkUpdate() { activity.runOnUiThread(updater::check); }
  @JavascriptInterface public void startUpdate() { activity.runOnUiThread(activity::startUpdate); }
  @JavascriptInterface public void installApp() { updater.installApp(); }
  /** The page has run well for a while: a copy on trial may stay. */
  @JavascriptInterface public void working() { activity.runOnUiThread(activity::pageWorks); }
}
