package io.github.vkardin.porih

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.MediaStore
import android.speech.RecognizerIntent
import android.util.Base64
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
import java.io.ByteArrayOutputStream
import java.lang.ref.WeakReference
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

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
    private var gone = false
    internal lateinit var updater: Updater
    internal val voice by lazy { Voice(applicationContext) }
    private val locator by lazy { Locator(this) { l -> fix(l) } }
    private var wantLocation = false
    private var trip = false
    private var pendingImage: Uri? = null
    private var pendingPress: String? = null
    private var asked: Pair<String, Int>? = null // what the page waits for from another screen
    private var output: Uri? = null
    private var toSave = ""
    private var backCallback: OnBackInvokedCallback? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        current = WeakReference(this)
        pendingShare = sharedText(intent)
        pendingImage = sharedImage(intent)
        pendingPress = intent?.getStringExtra("press")
        savedInstanceState?.let { asked = it.getString("asked")?.let { id -> id to it.getInt("askedCode") }; output = it.getString("output")?.let(Uri::parse); toSave = it.getString("toSave") ?: "" }

        if (applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE != 0) WebView.setWebContentsDebuggingEnabled(true)
        web = WebView(this).apply {
            setBackgroundColor(Color.parseColor(if (isDark()) "#0b1430" else "#e9effc"))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.setGeolocationEnabled(true)
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.mediaPlaybackRequiresUserGesture = true
            if (Build.VERSION.SDK_INT >= 26) setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false) // the trip goes on behind another app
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
        try { Updater.schedule(this) } catch (_: Exception) { /* updates are still offered when the app is opened */ }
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
        if (requestCode == REQ_TRIP) { if (wantLocation) locator.start(); return }
        if (requestCode != REQ_LOCATION) return
        val ok = hasLocation()
        geoCallback?.invoke(geoOrigin, ok, false)
        geoCallback = null
        if (!ok) Toast.makeText(this, R.string.location_needed, Toast.LENGTH_LONG).show()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        intent.getStringExtra("press")?.let { if (loaded) press(it) else pendingPress = it }
        sharedImage(intent)?.let { if (loaded) deliverImage(it) else pendingImage = it }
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

    @Suppress("DEPRECATION")
    private fun sharedImage(intent: Intent?): Uri? =
        if (intent?.action == Intent.ACTION_SEND && intent.type?.startsWith("image/") == true) intent.getParcelableExtra(Intent.EXTRA_STREAM) as? Uri else null

    internal fun js(code: String) = runOnUiThread { if (!isDestroyed && !gone) web.evaluateJavascript(code, null) }
    internal fun press(what: String) = js("window.porih && window.porih.press(${JSONObject.quote(what)})")
    private fun answer(id: String, value: String?) = js("window.porih && window.porih.answer(${JSONObject.quote(id)},${value != null},${if (value == null) "null" else JSONObject.quote(value)})")
    private fun fix(l: android.location.Location) =
        js("window.porih && window.porih.fix(${l.latitude},${l.longitude},${l.accuracy},${if (l.hasSpeed()) l.speed else 0f},${if (l.hasBearing()) l.bearing else -1f})")

    /** The page is up and can take what came before it. */
    internal fun pageReady() = runOnUiThread {
        pendingImage?.let { pendingImage = null; deliverImage(it) }
        pendingPress?.let { pendingPress = null; press(it) }
    }

    internal fun locate(onTrip: Boolean) = runOnUiThread {
        wantLocation = true
        trip = onTrip
        val need = mutableListOf<String>()
        if (!hasLocation()) { need += Manifest.permission.ACCESS_FINE_LOCATION; need += Manifest.permission.ACCESS_COARSE_LOCATION }
        if (onTrip && Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) need += Manifest.permission.POST_NOTIFICATIONS
        if (need.isNotEmpty()) requestPermissions(need.toTypedArray(), REQ_TRIP)
        locator.start()
    }

    /** Only the alert feed: it does not let web pages read it, the app may. */
    internal fun fetch(id: String, url: String) {
        if (!url.startsWith("https://siren.pp.ua/")) { answer(id, null); return }
        thread(name = "fetch") {
            answer(id, try {
                val c = URL(url).openConnection() as HttpURLConnection
                c.connectTimeout = 10_000; c.readTimeout = 15_000
                c.setRequestProperty("User-Agent", "Porih/" + BuildConfig.VERSION_NAME)
                if (c.responseCode == 200) c.inputStream.use { it.readBytes() }.decodeToString() else null
            } catch (_: Exception) { null })
        }
    }

    private fun askScreen(id: String, code: Int, intent: Intent) = runOnUiThread {
        asked = id to code
        try {
            @Suppress("DEPRECATION")
            startActivityForResult(intent, code)
        } catch (_: Exception) {
            asked = null
            Toast.makeText(this, R.string.no_app, Toast.LENGTH_LONG).show()
            answer(id, null)
        }
    }

    internal fun photo(id: String, name: String) {
        val values = ContentValues().apply {
            put(MediaStore.Images.Media.DISPLAY_NAME, name.replace(Regex("[^\\p{L}\\d -]"), "_") + " " + System.currentTimeMillis() + ".jpg")
            put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg")
            if (Build.VERSION.SDK_INT >= 29) put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/Porih")
        }
        val uri = try { contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values) } catch (_: Exception) { null }
        if (uri == null) { answer(id, null); return }
        output = uri
        askScreen(id, REQ_PHOTO, Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, uri).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION))
    }

    internal fun pickImage(id: String) = askScreen(id, REQ_IMAGE, Intent(Intent.ACTION_GET_CONTENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE))
    internal fun openFile(id: String) = askScreen(id, REQ_OPEN, Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE))
    internal fun listen(id: String, lang: String) = askScreen(id, REQ_LISTEN, Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM).putExtra(RecognizerIntent.EXTRA_LANGUAGE, when (lang) { "ru" -> "ru-RU"; "en" -> "en-GB"; else -> "uk-UA" }))
    internal fun saveFile(id: String, name: String, text: String) {
        toSave = text
        askScreen(id, REQ_SAVE, Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/json").addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE, name))
    }

    @Deprecated("The app has no libraries, the newer way needs one")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
        val id = asked?.takeIf { it.second == requestCode }?.first ?: return
        asked = null
        val uri = data?.data
        if (resultCode != RESULT_OK) {
            if (requestCode == REQ_PHOTO) output?.let { try { contentResolver.delete(it, null, null) } catch (_: Exception) {} }
            answer(id, null)
            return
        }
        when (requestCode) {
            REQ_PHOTO -> answer(id, output?.toString())
            REQ_LISTEN -> answer(id, data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull())
            REQ_IMAGE -> thread { answer(id, uri?.let(::picture)) }
            REQ_OPEN -> thread { answer(id, try { uri?.let { u -> contentResolver.openInputStream(u)?.use { it.readBytes().decodeToString() } } } catch (_: Exception) { null }) }
            REQ_SAVE -> thread { answer(id, try { uri?.let { u -> contentResolver.openOutputStream(u, "wt")?.use { it.write(toSave.toByteArray()) }; "ok" } } catch (_: Exception) { null }) }
        }
    }

    private fun deliverImage(uri: Uri) { thread { js("window.porih && window.porih.image(${JSONObject.quote(picture(uri) ?: "")})") } }

    /** A picture for the page, not larger than it needs to be read. */
    private fun picture(uri: Uri): String? = try {
        val bitmap = if (Build.VERSION.SDK_INT >= 28) {
            ImageDecoder.decodeBitmap(ImageDecoder.createSource(contentResolver, uri)) { d, info, _ ->
                val k = maxOf(info.size.width, info.size.height) / 2400f
                if (k > 1) d.setTargetSize((info.size.width / k).toInt(), (info.size.height / k).toInt())
                d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
            }
        } else {
            @Suppress("DEPRECATION")
            MediaStore.Images.Media.getBitmap(contentResolver, uri)
        }
        val out = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.JPEG, 90, out)
        "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
    } catch (e: Exception) { android.util.Log.w("Porih", "picture: $e"); null }

    private fun start(intent: Intent) = runOnUiThread { try { startActivity(intent) } catch (_: Exception) { Toast.makeText(this, R.string.no_app, Toast.LENGTH_LONG).show() } }
    internal fun view(uri: String) { val u = Uri.parse(uri); if (u.scheme == "content") start(Intent(Intent.ACTION_VIEW).setDataAndType(u, "image/*").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)) }
    internal fun sms(phone: String, text: String) = start(Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + Uri.encode(phone))).putExtra("sms_body", text))
    internal fun share(text: String) = start(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null))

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
        if (!gone) web.saveState(outState)
        asked?.let { outState.putString("asked", it.first); outState.putInt("askedCode", it.second) }
        output?.let { outState.putString("output", it.toString()) }
        if (toSave.length < 200_000) outState.putString("toSave", toSave)
    }

    override fun onResume() {
        super.onResume()
        if (!gone) web.onResume()
        if (wantLocation) locator.start()
        if (::updater.isInitialized) { updater.onResume(); updater.check() }
    }

    override fun onPause() {
        // On a trip the page and the position go on; otherwise nothing is spent behind other apps.
        if (!trip && !gone) { web.onPause(); locator.stop() }
        super.onPause()
    }

    override fun onDestroy() {
        if (Build.VERSION.SDK_INT >= 33) backCallback?.let { onBackInvokedDispatcher.unregisterOnBackInvokedCallback(it) }
        locator.stop()
        if (isFinishing) TripService.stop(applicationContext)
        if (current?.get() === this) current = null
        voice.close()
        if (!gone) web.destroy()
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

        /** Android may take the page's process away when memory is short: open the page again, the route is saved. */
        override fun onRenderProcessGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail): Boolean {
            android.util.Log.w("Porih", "page process gone, crashed: ${detail.didCrash()}")
            gone = true
            (view.parent as? android.view.ViewGroup)?.removeView(view)
            view.destroy()
            if (!isFinishing) recreate()
            return true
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
        internal var current: WeakReference<MainActivity>? = null
        private const val REQ_TRIP = 8
        private const val REQ_PHOTO = 11
        private const val REQ_IMAGE = 12
        private const val REQ_OPEN = 13
        private const val REQ_SAVE = 14
        private const val REQ_LISTEN = 15
        const val HOST = "appassets.androidplatform.net"
        const val ORIGIN = "https://$HOST"
        private const val REQ_LOCATION = 7
    }
}
