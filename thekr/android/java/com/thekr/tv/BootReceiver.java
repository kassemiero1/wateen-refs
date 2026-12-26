package com.thekr.tv;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.provider.Settings;

/** Opens Thekr when the box starts, and again after the app was updated. */
public class BootReceiver extends BroadcastReceiver {
  /** From Android 10, only apps allowed to "display over other apps" may open themselves. */
  static boolean needsPermission(Context context) {
    return Build.VERSION.SDK_INT >= 29 && !Settings.canDrawOverlays(context);
  }

  @Override
  public void onReceive(Context context, Intent intent) {
    if (needsPermission(context)) return;
    context.startActivity(new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
  }
}
