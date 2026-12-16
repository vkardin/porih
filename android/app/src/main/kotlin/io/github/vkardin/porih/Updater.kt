package io.github.vkardin.porih

import android.app.AlertDialog
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.widget.Toast
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import kotlin.concurrent.thread

/**
 * Updates an app installed from the project's GitHub releases: reads `latest.json` from the
 * `android-latest` release, downloads the APK only from this project's releases, checks its
 * SHA-256 and hands it to the system installer, which also checks the signature.
 */
class Updater(private val activity: MainActivity) {
    private val prefs = activity.getSharedPreferences("update", Context.MODE_PRIVATE)
    private var offered: JSONObject? = null
    private var waitingForPermission = false
    @Volatile private var busy = false

    private val fromStore: Boolean by lazy {
        val installer = try {
            if (Build.VERSION.SDK_INT >= 30) activity.packageManager.getInstallSourceInfo(activity.packageName).installingPackageName
            else legacyInstaller()
        } catch (_: Exception) { null }
        installer == "com.android.vending"
    }

    @Suppress("DEPRECATION")
    private fun legacyInstaller(): String? = activity.packageManager.getInstallerPackageName(activity.packageName)

    fun checkInBackground() {
        if (fromStore || busy) return
        val now = System.currentTimeMillis()
        if (now - prefs.getLong("checked_at", 0) < CHECK_EVERY_MS) return
        busy = true
        thread(name = "update-check") {
            try {
                val feed = JSONObject(get(FEED).use { it.readBytes() }.decodeToString())
                prefs.edit().putLong("checked_at", now).apply()
                val code = feed.getInt("versionCode")
                val apk = feed.getString("apk")
                val sha = feed.getString("sha256")
                val ok = apk.startsWith(RELEASES) && sha.matches(Regex("[0-9a-f]{64}")) && Build.VERSION.SDK_INT >= feed.optInt("minSdk", 26)
                val postponed = prefs.getInt("postponed", 0) == code && now - prefs.getLong("postponed_at", 0) < 2 * DAY
                if (ok && code > BuildConfig.VERSION_CODE && !postponed) activity.runOnUiThread { offer(feed) }
            } catch (_: Exception) {
                // Offline or GitHub is unreachable: try again next time.
            } finally {
                busy = false
            }
        }
    }

    private fun offer(feed: JSONObject) {
        if (activity.isFinishing) return
        offered = feed
        AlertDialog.Builder(activity)
            .setTitle(activity.getString(R.string.update_title, feed.getString("version")))
            .setMessage(R.string.update_text)
            .setPositiveButton(R.string.update_now) { _, _ -> install(feed) }
            .setNegativeButton(R.string.update_later) { _, _ ->
                prefs.edit().putInt("postponed", feed.getInt("versionCode")).putLong("postponed_at", System.currentTimeMillis()).apply()
            }
            .show()
    }

    fun onResume() {
        if (waitingForPermission && activity.packageManager.canRequestPackageInstalls()) {
            waitingForPermission = false
            offered?.let(::install)
        }
    }

    private fun install(feed: JSONObject) {
        if (!activity.packageManager.canRequestPackageInstalls()) {
            waitingForPermission = true
            Toast.makeText(activity, R.string.update_permission, Toast.LENGTH_LONG).show()
            activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}")))
            return
        }
        thread(name = "update-install") {
            try {
                val dir = File(activity.cacheDir, "updates").apply { mkdirs() }
                dir.listFiles()?.forEach { it.delete() }
                val file = File(dir, "porih.apk")
                get(feed.getString("apk")).use { input -> file.outputStream().use { input.copyTo(it) } }
                if (sha256(file) != feed.getString("sha256")) throw IOException("checksum mismatch")
                commit(file)
            } catch (e: Exception) {
                activity.runOnUiThread {
                    Toast.makeText(activity, activity.getString(R.string.update_failed, e.message ?: e.javaClass.simpleName), Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    private fun commit(apk: File) {
        val installer = activity.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(activity.packageName)
            if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
        val id = installer.createSession(params)
        installer.openSession(id).use { session ->
            session.openWrite("porih.apk", 0, apk.length()).use { out ->
                apk.inputStream().use { it.copyTo(out) }
                session.fsync(out)
            }
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
            val intent = Intent(activity, InstallReceiver::class.java)
            session.commit(PendingIntent.getBroadcast(activity, id, intent, flags).intentSender)
        }
    }

    private fun get(url: String): java.io.InputStream {
        var target = URL(url)
        repeat(5) {
            val c = target.openConnection() as HttpURLConnection
            c.connectTimeout = 15_000
            c.readTimeout = 30_000
            c.instanceFollowRedirects = false
            val code = c.responseCode
            if (code in 300..399) {
                target = URL(target, c.getHeaderField("Location"))
                c.disconnect()
            } else if (code == 200) {
                return c.inputStream
            } else {
                c.disconnect()
                throw IOException("HTTP $code")
            }
        }
        throw IOException("too many redirects")
    }

    private fun sha256(file: File): String {
        val md = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buf = ByteArray(64 * 1024)
            while (true) {
                val n = input.read(buf)
                if (n < 0) break
                md.update(buf, 0, n)
            }
        }
        return md.digest().joinToString("") { "%02x".format(it) }
    }

    companion object {
        private const val FEED = "https://github.com/vkardin/porih/releases/download/android-latest/latest.json"
        private const val RELEASES = "https://github.com/vkardin/porih/releases/download/"
        private const val CHECK_EVERY_MS = 6 * 60 * 60 * 1000L
        private const val DAY = 24 * 60 * 60 * 1000L
    }
}
