package app.ohara.reader

import android.content.Intent
import android.net.Uri
import android.view.KeyEvent
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import android.Manifest
import android.net.ConnectivityManager
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  private var web: WebView? = null
  private var volumeKeys = false
  private var link = ""

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // A recreated activity still carries its old intent; only a fresh start brings a new link.
    if (savedInstanceState == null) keepLink(intent)
    requestLocalNetworkPermission()
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    keepLink(intent)
  }

  private fun keepLink(intent: Intent?) {
    val data = intent?.takeIf { it.action == Intent.ACTION_VIEW }?.data ?: return
    if (data.scheme != "ohara-reader") return
    link = data.toString()
    web?.evaluateJavascript("window.dispatchEvent(new Event('ohara:link'))", null)
  }

  override fun dispatchKeyEvent(event: KeyEvent): Boolean {
    val step = when (event.keyCode) {
      KeyEvent.KEYCODE_VOLUME_DOWN -> 1
      KeyEvent.KEYCODE_VOLUME_UP -> -1
      else -> 0
    }
    if (!volumeKeys || step == 0) return super.dispatchKeyEvent(event)
    if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
      web?.evaluateJavascript("window.dispatchEvent(new CustomEvent('ohara:volume',{detail:$step}))", null)
    }
    return true
  }

  private fun addAppBridge(webView: WebView) {
    webView.addJavascriptInterface(object {
      @JavascriptInterface
      fun open(url: String) {
        val target = Uri.parse(url)
        if (target.scheme != "https") return
        runOnUiThread { runCatching { startActivity(Intent(Intent.ACTION_VIEW, target)) } }
      }

      @JavascriptInterface
      fun takeLink(): String = link.also { link = "" }

      @JavascriptInterface
      fun widget(json: String) = ReadingWidget.save(applicationContext, json)

      @JavascriptInterface
      fun canPinWidget(): Boolean = ReadingWidget.canPin(applicationContext)

      @JavascriptInterface
      fun pinWidget() = runOnUiThread { ReadingWidget.pin(applicationContext) }
    }, "OharaReaderApp")
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    web = webView
    addAppBridge(webView)
    addDownloadsBridge(webView)
    addAlertsBridge(webView)
    webView.addJavascriptInterface(object {
      @JavascriptInterface
      fun light(enabled: Boolean) {
        runOnUiThread {
          val controller = WindowCompat.getInsetsController(window, webView)
          controller.isAppearanceLightStatusBars = enabled
          controller.isAppearanceLightNavigationBars = enabled
        }
      }

      @JavascriptInterface
      fun reading(keepOn: Boolean, volume: Boolean) {
        runOnUiThread {
          volumeKeys = volume
          if (keepOn) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
          else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
      }

      @JavascriptInterface
      fun immersive(enabled: Boolean) {
        runOnUiThread {
          val controller = WindowCompat.getInsetsController(window, webView)
          if (enabled) {
            controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            controller.hide(WindowInsetsCompat.Type.systemBars())
          } else {
            controller.show(WindowInsetsCompat.Type.systemBars())
          }
        }
      }
    }, "OharaReaderBars")
  }

  private fun addDownloadsBridge(webView: WebView) {
    webView.addJavascriptInterface(object {
      @JavascriptInterface
      fun start(text: String) {
        runOnUiThread {
          requestNotificationPermission()
          DownloadService.start(applicationContext, text)
        }
      }

      /** Downloads the reader did not start by hand never put a dialog over the page. */
      @JavascriptInterface
      fun startQuietly(text: String) = runOnUiThread { DownloadService.start(applicationContext, text) }

      @JavascriptInterface
      fun askNotifications() = runOnUiThread { requestNotificationPermission() }

      @JavascriptInterface
      fun update(text: String) = DownloadService.update(applicationContext, text)

      @JavascriptInterface
      fun stop() = DownloadService.stop(applicationContext)

      @JavascriptInterface
      fun unmetered(): Boolean {
        val network = getSystemService(ConnectivityManager::class.java)
        return !network.isActiveNetworkMetered
      }
    }, "OharaReaderDownloads")
  }

  private fun addAlertsBridge(webView: WebView) {
    webView.addJavascriptInterface(object {
      @JavascriptInterface
      fun schedule(enabled: Boolean) {
        runOnUiThread {
          if (enabled) requestNotificationPermission()
          ChapterAlertsWorker.schedule(applicationContext, enabled)
        }
      }

      @JavascriptInterface
      fun checkNow() = ChapterAlertsWorker.checkNow(applicationContext)
    }, "OharaReaderAlerts")
  }

  private fun requestNotificationPermission() {
    if (Build.VERSION.SDK_INT >= 33 &&
      checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
    ) {
      requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), NOTIFICATION_PERMISSION_REQUEST)
    }
  }

  private fun requestLocalNetworkPermission() {
    if (Build.VERSION.SDK_INT >= 37 &&
      checkSelfPermission(Manifest.permission.ACCESS_LOCAL_NETWORK) != PackageManager.PERMISSION_GRANTED
    ) {
      requestPermissions(arrayOf(Manifest.permission.ACCESS_LOCAL_NETWORK), LOCAL_NETWORK_PERMISSION_REQUEST)
    }
  }

  private companion object {
    const val LOCAL_NETWORK_PERMISSION_REQUEST = 3701
    const val NOTIFICATION_PERMISSION_REQUEST = 3702
  }
}
