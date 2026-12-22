package io.github.vkardin.porih

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.WindowInsets
import android.view.WindowManager
import android.webkit.GeolocationPermissions
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import android.widget.Toast
import org.json.JSONObject

/**
 * The whole app is the web interface in assets/web, served from a private https origin so that
 * location and storage work as on a normal site. This activity adds what a page cannot do on its
 * own: shared text, the back button, keeping the screen on, vibration, other map apps, updates.
 */
class MainActivity : Activity() {
    private lateinit var web: WebView
    private var pendingShare: String? = null
    private var geoCallback: GeolocationPermissions.Callback? = null
    private var geoOrigin: String? = null
    private var loaded = false
    private lateinit var updater: Updater
    private var backCallback: OnBackInvokedCallback? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        pendingShare = sharedText(intent)

        web = WebView(this).apply {
            setBackgroundColor(Color.parseColor(if (isDark()) "#0f141f" else "#eef1f6"))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.setGeolocationEnabled(true)
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.mediaPlaybackRequiresUserGesture = true
            addJavascriptInterface(Bridge(this@MainActivity), "PorihApp")
            webViewClient = Client()
            webChromeClient = object : WebChromeClient() {
                override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
                    if (origin.trimEnd('/') != ORIGIN) { callback.invoke(origin, false, false); return }
                    if (hasLocation()) { callback.invoke(origin, true, false); return }
                    geoCallback = callback
                    geoOrigin = origin
                    requestPermissions(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION), REQ_LOCATION)
                }
            }
            setOnApplyWindowInsetsListener { v, insets -> passInsets(insets); v.onApplyWindowInsets(insets) }
        }
        setContentView(web)
        window.setDecorFitsSystemWindowsCompat()
        if (savedInstanceState != null) web.restoreState(savedInstanceState)
        if (web.url == null) web.loadUrl("$ORIGIN/web/index.html")

        if (Build.VERSION.SDK_INT >= 33) {
            backCallback = OnBackInvokedCallback { onBack() }.also {
                onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, it)
            }
        }
        updater = Updater(this)
        updater.checkInBackground()
    }

    private fun isDark() = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES

    @Suppress("DEPRECATION")
    private fun android.view.Window.setDecorFitsSystemWindowsCompat() {
        if (Build.VERSION.SDK_INT >= 30) setDecorFitsSystemWindows(false)
        else decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        statusBarColor = Color.TRANSPARENT
        navigationBarColor = Color.TRANSPARENT
        if (Build.VERSION.SDK_INT >= 29) isNavigationBarContrastEnforced = false
        // Dark icons in the system bars on the light theme, light ones on the dark.
        if (Build.VERSION.SDK_INT >= 30) {
            val light = android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            insetsController?.setSystemBarsAppearance(if (isDark()) 0 else light, light)
        } else if (!isDark()) {
            decorView.systemUiVisibility = decorView.systemUiVisibility or View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
        }
    }

    /** The theme can change in the middle of a trip (a schedule, battery saver): the page follows by itself. */
    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        web.setBackgroundColor(Color.parseColor(if (isDark()) "#0f141f" else "#eef1f6"))
        window.setDecorFitsSystemWindowsCompat()
    }

    /** The page draws under the system bars; it gets their size as CSS pixels. */
    private var lastInsets = "0,0"
    @Suppress("DEPRECATION")
    private fun passInsets(insets: WindowInsets) {
        val d = resources.displayMetrics.density
        val (top, bottom) = if (Build.VERSION.SDK_INT >= 30) {
            val i = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
            val ime = insets.getInsets(WindowInsets.Type.ime()).bottom
            i.top to maxOf(i.bottom, ime)
        } else {
            insets.systemWindowInsetTop to insets.systemWindowInsetBottom
        }
        lastInsets = "${(top / d).toInt()},${(bottom / d).toInt()}"
        if (loaded) applyInsets()
    }
    private fun applyInsets() {
        val (t, b) = lastInsets.split(',')
        web.evaluateJavascript("document.documentElement.style.setProperty('--sat','${t}px');document.documentElement.style.setProperty('--sab','${b}px')", null)
    }

    private fun hasLocation() = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
        checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != REQ_LOCATION) return
        val ok = hasLocation()
        geoCallback?.invoke(geoOrigin, ok, false)
        geoCallback = null
        if (!ok) Toast.makeText(this, R.string.location_needed, Toast.LENGTH_LONG).show()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        val text = sharedText(intent) ?: return
        if (loaded) deliverShare(text) else pendingShare = text
    }

    private fun sharedText(intent: Intent?): String? {
        intent ?: return null
        val text = when (intent.action) {
            Intent.ACTION_SEND -> intent.getStringExtra(Intent.EXTRA_TEXT)
            Intent.ACTION_PROCESS_TEXT -> intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString()
            else -> null
        }
        return text?.trim()?.takeIf { it.isNotEmpty() }?.take(20_000)
    }

    private fun deliverShare(text: String) {
        web.evaluateJavascript("window.porih && window.porih.receiveShare(${JSONObject.quote(text)})", null)
    }

    /** The page answers whether it closed something; when it did not, the app goes to the background. */
    private fun onBack() {
        web.evaluateJavascript("window.porih ? window.porih.back() : false") { result ->
            if (result != "true") moveTaskToBack(true)
        }
    }

    @Deprecated("Used before Android 13")
    @Suppress("DEPRECATION")
    override fun onBackPressed() = onBack()

    internal fun takeShared(): String? = pendingShare.also { pendingShare = null }

    internal fun keepScreenOn(on: Boolean) = runOnUiThread {
        if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    internal fun openMaps(lat: Double, lon: Double, label: String) = runOnUiThread {
        val uri = Uri.parse("geo:$lat,$lon?q=$lat,$lon(${Uri.encode(label)})")
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (_: Exception) {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://www.google.com/maps/dir/?api=1&destination=$lat,$lon")))
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
        if (::updater.isInitialized) updater.onResume()
    }

    override fun onPause() {
        web.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        if (Build.VERSION.SDK_INT >= 33) backCallback?.let { onBackInvokedDispatcher.unregisterOnBackInvokedCallback(it) }
        web.destroy()
        super.onDestroy()
    }

    /** Serves assets/web under the app's own https origin; everything else goes to the network. */
    private inner class Client : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            val url = request.url
            if (url.scheme != "https" || url.host != HOST) return null
            val path = url.path?.trimStart('/') ?: return notFound()
            if (!path.startsWith("web/") || path.contains("..")) return notFound()
            return try {
                val mime = when (path.substringAfterLast('.')) {
                    "html" -> "text/html"; "js", "mjs" -> "text/javascript"; "css" -> "text/css"
                    "json" -> "application/json"; "svg" -> "image/svg+xml"; "png" -> "image/png"
                    else -> "application/octet-stream"
                }
                WebResourceResponse(mime, "utf-8", assets.open(path)).apply {
                    responseHeaders = mapOf("Cache-Control" to "no-cache")
                }
            } catch (_: Exception) {
                notFound()
            }
        }

        private fun notFound() = WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), null)

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (request.url.host == HOST) return false
            try { startActivity(Intent(Intent.ACTION_VIEW, request.url)) } catch (_: Exception) {}
            return true
        }

        override fun onPageFinished(view: WebView, url: String) {
            loaded = true
            applyInsets()
            pendingShare?.let { pendingShare = null; deliverShare(it) }
        }
    }

    companion object {
        const val HOST = "appassets.androidplatform.net"
        const val ORIGIN = "https://$HOST"
        private const val REQ_LOCATION = 7
    }
}
