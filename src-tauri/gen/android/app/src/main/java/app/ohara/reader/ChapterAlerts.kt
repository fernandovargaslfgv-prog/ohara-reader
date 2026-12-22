package app.ohara.reader

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit
import org.json.JSONObject

/** Looks for new chapters in the Suwayomi library, even with the app closed. Read only. */
class ChapterAlertsWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
  override fun doWork(): Result {
    val manual = inputData.getBoolean(MANUAL, false)
    return try {
      lookForNews(manual)
      Result.success()
    } catch (_: Exception) {
      if (manual) notify(tr("No se pudo consultar tu servidor", "Could not check your server"), tr("Abre la app e inténtalo de nuevo.", "Open the app and try again."))
      if (manual) Result.failure() else Result.success()
    }
  }

  private fun lookForNews(manual: Boolean) {
    val file = File(applicationContext.noBackupFilesDir, "chapter-alerts.json")
    if (!file.exists()) return
    val session = JSONObject(file.readText())
    val url = session.getString("url").trimEnd('/')
    var access: String? = null
    if (!session.isNull("refreshToken")) {
      val input = JSONObject().put("refreshToken", session.getString("refreshToken"))
      access = post(
        url, "mutation R(\$input: RefreshTokenInput!) { refreshToken(input: \$input) { accessToken } }",
        JSONObject().put("input", input), null
      ).getJSONObject("refreshToken").getString("accessToken")
    }
    val nodes = post(
      url,
      "query { chapters(filter: {inLibrary: {equalTo: true}}, first: 100, order: [{by: FETCHED_AT, byType: DESC}]) " +
        "{ nodes { id fetchedAt isRead manga { id title inLibraryAt } } } }",
      null, access
    ).getJSONObject("chapters").getJSONArray("nodes")

    val seen = applicationContext.getSharedPreferences("chapter-alerts", Context.MODE_PRIVATE)
    val last = seen.getLong(url, -1)
    var newest = last
    val fresh = LinkedHashMap<String, Int>()
    for (i in 0 until nodes.length()) {
      val chapter = nodes.getJSONObject(i)
      val id = chapter.getLong("id")
      newest = maxOf(newest, id)
      val manga = chapter.getJSONObject("manga")
      // Chapters that arrived together with a work just added to the library are not news.
      val added = chapter.optLong("fetchedAt") <= manga.optLong("inLibraryAt") + 120
      if (last >= 0 && id > last && !chapter.getBoolean("isRead") && !added) {
        val title = manga.getString("title")
        fresh[title] = (fresh[title] ?: 0) + 1
      }
    }
    seen.edit().putLong(url, newest).apply()

    if (fresh.isNotEmpty()) {
      val total = fresh.values.sum()
      val lines = fresh.entries.joinToString("\n") { "${it.key} · ${it.value}" }
      notify(if (total == 1) tr("1 capítulo nuevo", "1 new chapter") else tr("$total capítulos nuevos", "$total new chapters"), lines)
    } else if (manual) {
      notify(tr("No hay capítulos nuevos", "No new chapters"), tr("Los avisos funcionan.", "Alerts are working."))
    }
  }

  private fun post(base: String, query: String, variables: JSONObject?, token: String?): JSONObject {
    val connection = URL("$base/api/graphql").openConnection() as HttpURLConnection
    try {
      connection.requestMethod = "POST"
      connection.instanceFollowRedirects = false
      connection.connectTimeout = 20_000
      connection.readTimeout = 40_000
      connection.doOutput = true
      connection.setRequestProperty("Content-Type", "application/json")
      if (token != null) connection.setRequestProperty("Authorization", "Bearer $token")
      val body = JSONObject().put("query", query)
      if (variables != null) body.put("variables", variables)
      connection.outputStream.use { it.write(body.toString().toByteArray()) }
      if (connection.responseCode != 200) throw java.io.IOException("HTTP ${connection.responseCode}")
      return JSONObject(connection.inputStream.bufferedReader().use { it.readText() }).getJSONObject("data")
    } finally {
      connection.disconnect()
    }
  }

  private fun notify(title: String, text: String) {
    val manager = applicationContext.getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= 26) {
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL, tr("Capítulos nuevos", "New chapters"), NotificationManager.IMPORTANCE_DEFAULT)
      )
    }
    val open = PendingIntent.getActivity(
      applicationContext, 0, Intent(applicationContext, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE
    )
    @Suppress("DEPRECATION")
    val builder = if (Build.VERSION.SDK_INT >= 26) android.app.Notification.Builder(applicationContext, CHANNEL)
    else android.app.Notification.Builder(applicationContext)
    manager.notify(
      4201,
      builder.setSmallIcon(android.R.drawable.stat_notify_chat)
        .setContentTitle(title)
        .setContentText(text.lineSequence().first())
        .setStyle(android.app.Notification.BigTextStyle().bigText(text))
        .setContentIntent(open)
        .setAutoCancel(true)
        .build()
    )
  }

  companion object {
    private const val CHANNEL = "new-chapters"
    private const val MANUAL = "manual"
    private const val PERIODIC = "ohara-new-chapters"
    private val online = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

    fun schedule(context: Context, enabled: Boolean) {
      val work = WorkManager.getInstance(context)
      if (!enabled) {
        work.cancelUniqueWork(PERIODIC)
        return
      }
      val request = PeriodicWorkRequestBuilder<ChapterAlertsWorker>(6, TimeUnit.HOURS).setConstraints(online).build()
      work.enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.KEEP, request)
    }

    fun checkNow(context: Context) {
      val request = OneTimeWorkRequestBuilder<ChapterAlertsWorker>()
        .setInputData(workDataOf(MANUAL to true))
        .build()
      WorkManager.getInstance(context).enqueueUniqueWork("$PERIODIC-now", ExistingWorkPolicy.REPLACE, request)
    }
  }
}
