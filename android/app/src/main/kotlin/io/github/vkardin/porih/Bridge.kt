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
}
