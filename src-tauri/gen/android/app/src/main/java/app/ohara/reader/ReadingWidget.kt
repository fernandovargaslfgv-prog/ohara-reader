package app.ohara.reader

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.util.Base64
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject

/** Home screen widget: the chapter to carry on with. The app hands over its content; it never asks the server. */
class ReadingWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    val views = views(context)
    ids.forEach { manager.updateAppWidget(it, views) }
  }

  companion object {
    private const val STORE = "reading_widget"
    private const val MAX_LENGTH = 400_000

    fun save(context: Context, json: String) {
      if (json.length > MAX_LENGTH || runCatching { JSONObject(json) }.isFailure) return
      context.getSharedPreferences(STORE, Context.MODE_PRIVATE).edit().putString("work", json).apply()
      val manager = AppWidgetManager.getInstance(context)
      val ids = manager.getAppWidgetIds(ComponentName(context, ReadingWidget::class.java))
      if (ids.isNotEmpty()) manager.updateAppWidget(ids, views(context))
    }

    fun canPin(context: Context) = Build.VERSION.SDK_INT >= 26 && AppWidgetManager.getInstance(context).isRequestPinAppWidgetSupported

    fun pin(context: Context) {
      if (Build.VERSION.SDK_INT >= 26 && canPin(context)) {
        AppWidgetManager.getInstance(context).requestPinAppWidget(ComponentName(context, ReadingWidget::class.java), null, null)
      }
    }

    private fun views(context: Context): RemoteViews {
      val saved = context.getSharedPreferences(STORE, Context.MODE_PRIVATE).getString("work", null)
      val work = saved?.let { runCatching { JSONObject(it) }.getOrNull() }
      val views = RemoteViews(context.packageName, R.layout.widget_reading)
      val open = Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      if (work == null) {
        views.setTextViewText(R.id.widget_title, context.getString(R.string.app_name))
        views.setTextViewText(R.id.widget_chapter, context.getString(R.string.widget_empty))
        views.setViewVisibility(R.id.widget_logo, View.VISIBLE)
        views.setViewVisibility(R.id.widget_cover, View.GONE)
      } else {
        views.setTextViewText(R.id.widget_title, work.optString("title"))
        views.setTextViewText(R.id.widget_chapter, work.optString("chapter"))
        val cover = runCatching {
          Base64.decode(work.optString("cover"), Base64.DEFAULT).let { BitmapFactory.decodeByteArray(it, 0, it.size) }
        }.getOrNull()
        views.setViewVisibility(R.id.widget_logo, if (cover == null) View.VISIBLE else View.GONE)
        views.setViewVisibility(R.id.widget_cover, if (cover == null) View.GONE else View.VISIBLE)
        if (cover != null) views.setImageViewBitmap(R.id.widget_cover, cover)
        open.action = Intent.ACTION_VIEW
        open.data = Uri.Builder().scheme("ohara-reader").authority("read")
          .appendQueryParameter("manga", work.optString("manga"))
          .appendQueryParameter("source", work.optString("source"))
          .appendQueryParameter("chapter", work.optString("chapterId")).build()
      }
      views.setOnClickPendingIntent(
        R.id.widget_root,
        PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE),
      )
      return views
    }
  }
}
