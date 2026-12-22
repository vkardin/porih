package io.github.vkardin.porih

import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.webkit.JavascriptInterface

/** What the page can ask of the phone, as `window.PorihApp`. Only the app's own page is loaded. */
class Bridge(private val activity: MainActivity) {
    @JavascriptInterface
    fun takeShared(): String? = activity.takeShared()

    @JavascriptInterface
    fun keepScreenOn(on: Boolean) = activity.keepScreenOn(on)

    @JavascriptInterface
    fun openMaps(lat: Double, lon: Double, label: String) = activity.openMaps(lat, lon, label)

    @JavascriptInterface
    fun version(): String = BuildConfig.VERSION_NAME

    @JavascriptInterface
    fun readClipboard(): String {
        val cm = activity.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        val clip = cm.primaryClip ?: return ""
        return (0 until clip.itemCount).joinToString("\n") { clip.getItemAt(it).coerceToText(activity).toString() }.take(20_000)
    }

    @JavascriptInterface
    fun vibrate(ms: Int) {
        val vibrator = if (Build.VERSION.SDK_INT >= 31) {
            (activity.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            activity.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
        }
        vibrator.vibrate(VibrationEffect.createOneShot(ms.coerceIn(10, 1000).toLong(), VibrationEffect.DEFAULT_AMPLITUDE))
    }

    // What takes time answers through window.porih.answer(id, ok, value).
    @JavascriptInterface
    fun get(id: String, url: String) = activity.fetch(id, url)

    @JavascriptInterface
    fun photo(id: String, name: String) = activity.photo(id, name)

    @JavascriptInterface
    fun pickImage(id: String) = activity.pickImage(id)

    @JavascriptInterface
    fun listen(id: String, lang: String) = activity.listen(id, lang)

    @JavascriptInterface
    fun saveFile(id: String, name: String, text: String) = activity.saveFile(id, name, text)

    @JavascriptInterface
    fun openFile(id: String) = activity.openFile(id)

    @JavascriptInterface
    fun ready() = activity.pageReady()

    @JavascriptInterface
    fun location(trip: Boolean) = activity.locate(trip)

    @JavascriptInterface
    fun trip(json: String) = activity.runOnUiThread { TripService.update(activity, json) }

    @JavascriptInterface
    fun speak(text: String, lang: String) = activity.runOnUiThread { activity.voice.say(text, lang) }

    @JavascriptInterface
    fun hush() = activity.runOnUiThread { activity.voice.hush() }

    @JavascriptInterface
    fun notify(title: String, text: String) = TripService.alert(activity, title, text)

    @JavascriptInterface
    fun checkUpdate() = activity.runOnUiThread { activity.updater.check(byHand = true) }

    /** Whether new versions install themselves; empty where Android cannot do that. */
    @JavascriptInterface
    fun autoUpdate(): String = if (Build.VERSION.SDK_INT < 31) "" else Updater.auto(activity).toString()

    @JavascriptInterface
    fun setAutoUpdate(on: Boolean) {
        Updater.prefs(activity).edit().putBoolean("auto", on).apply()
        Updater.schedule(activity)
    }

    @JavascriptInterface
    fun openUri(uri: String) = activity.view(uri)

    @JavascriptInterface
    fun sms(phone: String, text: String) = activity.sms(phone, text)

    @JavascriptInterface
    fun share(text: String) = activity.share(text)
}
