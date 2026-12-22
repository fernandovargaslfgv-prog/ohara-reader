package app.ohara.reader

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager

/** Keeps the process alive while chapters download; the download itself runs in the app. */
class DownloadService : Service() {
  private var wakeLock: PowerManager.WakeLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val notification = build(this, intent?.getStringExtra(TEXT) ?: "")
    if (Build.VERSION.SDK_INT >= 29) {
      startForeground(ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
    } else {
      startForeground(ID, notification)
    }
    if (wakeLock == null) {
      wakeLock = getSystemService(PowerManager::class.java)
        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ohara:downloads")
        .apply { acquire(3 * 60 * 60 * 1000L) }
    }
    return START_NOT_STICKY
  }

  // Android 15 limits how long a data sync service may run.
  override fun onTimeout(startId: Int, fgsType: Int) = stopSelf()

  override fun onTaskRemoved(rootIntent: Intent?) = stopSelf()

  override fun onDestroy() {
    wakeLock?.let { if (it.isHeld) it.release() }
    wakeLock = null
    super.onDestroy()
  }

  companion object {
    private const val ID = 4101
    private const val CHANNEL = "downloads"
    private const val TEXT = "text"
    @Volatile private var running = false

    private fun build(context: Context, text: String): Notification {
      val manager = context.getSystemService(NotificationManager::class.java)
      if (Build.VERSION.SDK_INT >= 26) {
        manager.createNotificationChannel(
          NotificationChannel(CHANNEL, tr("Descargas", "Downloads"), NotificationManager.IMPORTANCE_LOW)
        )
      }
      val open = PendingIntent.getActivity(
        context, 0, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE
      )
      @Suppress("DEPRECATION")
      val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(context, CHANNEL) else Notification.Builder(context)
      return builder
        .setSmallIcon(android.R.drawable.stat_sys_download)
        .setContentTitle("Ohara Reader")
        .setContentText(text)
        .setContentIntent(open)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .build()
    }

    fun start(context: Context, text: String) {
      val intent = Intent(context, DownloadService::class.java).putExtra(TEXT, text)
      try {
        if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent)
        running = true
      } catch (_: IllegalStateException) {
        // Android refuses to start it from the background; downloads continue while the app lives.
      }
    }

    fun update(context: Context, text: String) {
      if (running) context.getSystemService(NotificationManager::class.java).notify(ID, build(context, text))
    }

    fun stop(context: Context) {
      running = false
      context.stopService(Intent(context, DownloadService::class.java))
    }
  }
}
