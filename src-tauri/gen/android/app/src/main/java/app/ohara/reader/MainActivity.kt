package app.ohara.reader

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
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    requestLocalNetworkPermission()
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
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
