package com.thekr.tv;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.BindException;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.Charset;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Sockets for the phone panel. The answers come from JavaScript (thekr/tv/src/service/server.ts):
 * each request waits here under a number, the page takes it, and queues its answer back.
 */
class HttpServer {
  /** Tells the page about a request; called on a connection's own thread. */
  interface Page { void event(int id, String type); }

  private static final Charset LATIN1 = Charset.forName("ISO-8859-1");
  private static final int MAX_CONNECTIONS = 40;
  private static final int MAX_HEAD = 16 * 1024;
  /** Slightly above the limit in server.ts, so its own error answer is used. */
  private static final int MAX_BODY = 2 * 1024 * 1024 + 1024;
  private static final int FIRST_ANSWER_SECONDS = 30;
  /** server.ts pings open event streams every 25 s; a silent one is dead. */
  private static final int NEXT_PART_SECONDS = 70;
  private static final byte[] END = new byte[0];

  private static class Connection {
    String request;
    final LinkedBlockingQueue<Object> parts = new LinkedBlockingQueue<>();
  }
  private static class Asset { final String path; Asset(String path) { this.path = path; } }

  private final Site site;
  private final Page page;
  private final Map<Integer, Connection> connections = new ConcurrentHashMap<>();
  private final AtomicInteger lastId = new AtomicInteger();
  private ServerSocket socket;

  HttpServer(Site site, Page page) { this.site = site; this.page = page; }

  /** Returns "" or an error code as Node names it. */
  synchronized String listen(int port) {
    // The page was reloaded (after an update). Keep the open port: closing it first can leave it
    // busy for a moment, and the panel would move to another port than the phones have saved.
    if (socket != null && socket.getLocalPort() == port) { dropConnections(); return ""; }
    close();
    try {
      ServerSocket s = new ServerSocket();
      s.setReuseAddress(true);
      s.bind(new InetSocketAddress(port));
      socket = s;
      Thread t = new Thread(() -> accept(s), "thekr-http");
      t.setDaemon(true);
      t.start();
      return "";
    } catch (BindException e) {
      return "EADDRINUSE";
    } catch (IOException e) {
      return String.valueOf(e.getMessage());
    }
  }

  synchronized void close() {
    if (socket != null) { try { socket.close(); } catch (IOException e) { /* closed */ } }
    socket = null;
    dropConnections();
  }

  private void dropConnections() { for (Connection c : connections.values()) c.parts.add(END); }

  private void accept(ServerSocket s) {
    while (!s.isClosed()) {
      try {
        Socket client = s.accept();
        if (connections.size() >= MAX_CONNECTIONS) { client.close(); continue; }
        Thread t = new Thread(() -> serve(client), "thekr-client");
        t.setDaemon(true);
        t.start();
      } catch (IOException e) { /* one failed connection, or the server closed */ }
    }
  }

  private void serve(Socket client) {
    int id = lastId.incrementAndGet();
    Connection c = new Connection();
    try {
      client.setSoTimeout(15000);
      c.request = read(new BufferedInputStream(client.getInputStream()));
      if (c.request == null) return;
      connections.put(id, c);
      page.event(id, "request");
      OutputStream out = new BufferedOutputStream(client.getOutputStream());
      int wait = FIRST_ANSWER_SECONDS;
      while (true) {
        Object part = c.parts.poll(wait, TimeUnit.SECONDS);
        if (part == null || part == END) break;
        if (part instanceof Asset) copy(((Asset) part).path, out); else out.write((byte[]) part);
        if (c.parts.isEmpty()) out.flush();
        wait = NEXT_PART_SECONDS;
      }
      out.flush();
    } catch (IOException | JSONException | InterruptedException e) {
      // The phone left or sent something broken.
    } finally {
      if (connections.remove(id) != null) page.event(id, "close");
      try { client.close(); } catch (IOException e) { /* closed */ }
    }
  }

  private void copy(String path, OutputStream out) throws IOException {
    try (InputStream in = site.open(path)) { Files.copy(in, out, Long.MAX_VALUE); }
  }

  /** Reads one request as JSON for the page; the body has one character per byte. */
  private static String read(InputStream in) throws IOException, JSONException {
    ByteArrayOutputStream head = new ByteArrayOutputStream();
    int end = 0; // how much of \r\n\r\n has been seen
    while (end < 4) {
      int b = in.read();
      if (b < 0 || head.size() > MAX_HEAD) return null;
      head.write(b);
      end = b == (end % 2 == 0 ? '\r' : '\n') ? end + 1 : b == '\r' ? 1 : 0;
    }
    String[] lines = new String(head.toByteArray(), LATIN1).split("\r\n");
    String[] first = lines[0].split(" ");
    if (first.length != 3) return null;
    JSONObject headers = new JSONObject();
    for (int i = 1; i < lines.length; i++) {
      int colon = lines[i].indexOf(':');
      if (colon > 0) headers.put(lines[i].substring(0, colon).trim().toLowerCase(Locale.US), lines[i].substring(colon + 1).trim());
    }
    int length;
    try { length = Integer.parseInt(headers.optString("content-length", "0")); } catch (NumberFormatException e) { return null; }
    if (length < 0) return null;
    byte[] body = new byte[Math.min(length, MAX_BODY)];
    for (int n = 0; n < body.length; ) {
      int got = in.read(body, n, body.length - n);
      if (got < 0) return null;
      n += got;
    }
    return new JSONObject().put("method", first[0]).put("url", first[1]).put("headers", headers)
        .put("body", new String(body, LATIN1)).toString();
  }

  /* ---- called by the page ---- */

  String takeRequest(int id) {
    Connection c = connections.get(id);
    if (c == null) return "";
    String request = c.request;
    c.request = null;
    return request == null ? "" : request;
  }

  void head(int id, int status, String headersJson) {
    StringBuilder s = new StringBuilder("HTTP/1.1 " + status + " " + (status < 400 ? "OK" : "Error") + "\r\n");
    try {
      JSONObject headers = new JSONObject(headersJson);
      for (Iterator<String> names = headers.keys(); names.hasNext(); ) {
        String name = names.next();
        if (!name.equalsIgnoreCase("Connection")) s.append(name).append(": ").append(headers.getString(name)).append("\r\n");
      }
    } catch (JSONException e) { /* none */ }
    add(id, s.append("Connection: close\r\n\r\n").toString().getBytes(LATIN1));
  }

  void write(int id, String text) { add(id, text.getBytes(Files.UTF8)); }
  void asset(int id, String path) { add(id, new Asset(path)); }
  void end(int id) { add(id, END); }

  private void add(int id, Object part) {
    Connection c = connections.get(id);
    if (c != null) c.parts.add(part);
  }
}
