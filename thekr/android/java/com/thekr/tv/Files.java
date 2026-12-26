package com.thekr.tv;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.Charset;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/** Small file helpers. */
class Files {
  static final Charset UTF8 = Charset.forName("UTF-8");

  static void copy(InputStream in, OutputStream out, long limit) throws IOException {
    byte[] buf = new byte[16 * 1024];
    long total = 0;
    for (int n; (n = in.read(buf)) > 0; ) {
      total += n;
      if (total > limit) throw new IOException("too large");
      out.write(buf, 0, n);
    }
  }

  static String text(InputStream in) throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    copy(in, out, 8 * 1024 * 1024);
    return new String(out.toByteArray(), UTF8);
  }

  static void delete(File f) {
    File[] inside = f.listFiles();
    if (inside != null) for (File x : inside) delete(x);
    f.delete();
  }

  /** Unpacks into a folder; refuses names that point outside it. */
  static void unzip(InputStream from, File folder, long limit) throws IOException {
    String root = folder.getCanonicalPath() + File.separator;
    try (ZipInputStream zip = new ZipInputStream(from)) {
      for (ZipEntry e; (e = zip.getNextEntry()) != null; ) {
        File target = new File(folder, e.getName()).getCanonicalFile();
        if (!(target.getPath() + File.separator).startsWith(root)) throw new IOException("bad name in update");
        if (e.isDirectory()) { target.mkdirs(); continue; }
        target.getParentFile().mkdirs();
        try (FileOutputStream out = new FileOutputStream(target)) {
          copy(zip, out, limit);
          out.getFD().sync();
        }
      }
    }
  }
}
