package io.github.vkardin.porih

import android.app.ActivityManager
import android.app.AlertDialog
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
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
 *
 * An install closes the running app, so the automatic one (Android 12+) happens only while the app is
 * not on the screen and there is no trip.
 */
class Updater(private val activity: MainActivity) {
    private val prefs = activity.getSharedPreferences("update", Context.MODE_PRIVATE)
    private var offered: JSONObject? = null
    private var waitingForPermission = false
    @Volatile private var busy = false
    private var retried = false // the network is often not up yet in the first seconds

    private val fromStore: Boolean by lazy {
        val installer = try {
            if (Build.VERSION.SDK_INT >= 30) activity.packageManager.getInstallSourceInfo(activity.packageName).installingPackageName
            else legacyInstaller()
        } catch (_: Exception) { null }
        installer == "com.android.vending"
    }

    @Suppress("DEPRECATION")
    private fun legacyInstaller(): String? = activity.packageManager.getInstallerPackageName(activity.packageName)

    /** On opening the app at most every 6 hours; by hand always, and then the answer is told either way. */
    fun check(byHand: Boolean = false) {
        if (busy) return
        if (fromStore) { if (byHand) say(R.string.update_store); return }
        val now = System.currentTimeMillis()
        if (!byHand && (now - prefs.getLong("checked_at", 0) < CHECK_EVERY_MS || TripService.running)) return
        busy = true
        thread(name = "update-check") {
            try {
                val feed = latest(activity)
                val code = feed?.optInt("versionCode") ?: 0
                val postponed = prefs.getInt("postponed", 0) == code && now - prefs.getLong("postponed_at", 0) < 2 * DAY
                if (feed != null && (byHand || !postponed)) activity.runOnUiThread { offer(feed) }
                else if (feed == null && byHand) say(R.string.update_none)
            } catch (_: Exception) {
                // Offline or GitHub is unreachable: try again next time.
                if (byHand) say(R.string.update_offline)
                else if (!retried) { retried = true; android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({ if (!activity.isDestroyed) check() }, 30_000) }
            } finally {
                busy = false
            }
        }
    }

    private fun say(text: Int) = activity.runOnUiThread { Toast.makeText(activity, text, Toast.LENGTH_LONG).show() }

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
                val file = download(activity, feed)
                prefs.edit().putLong("by_hand_at", System.currentTimeMillis()).remove("auto_session").commit()
                commit(activity, file, false)
            } catch (e: Exception) {
                activity.runOnUiThread {
                    Toast.makeText(activity, activity.getString(R.string.update_failed, e.message ?: e.javaClass.simpleName), Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    companion object {
        private const val FEED = "https://github.com/vkardin/porih/releases/download/android-latest/latest.json"
        private const val RELEASES = "https://github.com/vkardin/porih/releases/download/"
        private const val CHECK_EVERY_MS = 6 * 60 * 60 * 1000L
        private const val DAY = 24 * 60 * 60 * 1000L

        fun prefs(c: Context) = c.getSharedPreferences("update", Context.MODE_PRIVATE)
        fun auto(c: Context) = prefs(c).getBoolean("auto", true)

        /** A newer version that fits this phone, or null. */
        private fun latest(c: Context): JSONObject? {
            val feed = JSONObject(get(FEED).use { it.readBytes() }.decodeToString())
            prefs(c).edit().putLong("checked_at", System.currentTimeMillis()).apply()
            val ok = feed.getString("apk").startsWith(RELEASES) && feed.getString("sha256").matches(Regex("[0-9a-f]{64}")) && Build.VERSION.SDK_INT >= feed.optInt("minSdk", 26)
            return if (ok && feed.getInt("versionCode") > BuildConfig.VERSION_CODE) feed else null
        }

        private fun download(c: Context, feed: JSONObject): File {
            val dir = File(c.cacheDir, "updates").apply { mkdirs() }
            dir.listFiles()?.forEach { it.delete() }
            val file = File(dir, "porih.apk")
            get(feed.getString("apk")).use { input -> file.outputStream().use { input.copyTo(it) } }
            if (sha256(file) != feed.getString("sha256")) throw IOException("checksum mismatch")
            return file
        }

        private fun free(): Boolean {
            val info = ActivityManager.RunningAppProcessInfo()
            ActivityManager.getMyMemoryState(info)
            return !TripService.running && info.importance > ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND_SERVICE
        }

        /** Looks for a version twice a day while the app is closed. */
        fun schedule(c: Context) {
            if (Build.VERSION.SDK_INT < 31) return
            val jobs = c.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler
            if (!auto(c)) { jobs.cancel(JOB); return }
            if (jobs.getPendingJob(JOB) != null) return
            jobs.schedule(JobInfo.Builder(JOB, ComponentName(c, UpdateJob::class.java)).setPeriodic(12 * 60 * 60 * 1000L)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setRequiresBatteryNotLow(true).setPersisted(true).build())
        }

        internal fun autoInstall(c: Context) {
            // Silent only if this app installed its current version itself; otherwise the app offers it when opened.
            val own = Build.VERSION.SDK_INT >= 31 && c.packageManager.getInstallSourceInfo(c.packageName).installingPackageName == c.packageName
            if (!silent || !own || !auto(c) || !free() || !c.packageManager.canRequestPackageInstalls()) return
            val feed = latest(c) ?: return
            if (prefs(c).getInt("auto_failed", 0) == feed.getInt("versionCode")) return
            val file = download(c, feed)
            prefs(c).edit().putInt("auto_code", feed.getInt("versionCode")).apply()
            if (free()) commit(c, file, true)
        }

        /** True when the session was the automatic one: nobody is asked or told, the app offers this version when opened. */
        internal fun autoFailed(c: Context, session: Int): Boolean {
            val p = prefs(c)
            if (session != p.getInt("auto_session", -1)) return false
            try { c.packageManager.packageInstaller.abandonSession(session) } catch (_: Exception) { /* already gone */ }
            p.edit().remove("auto_session").putInt("auto_failed", p.getInt("auto_code", 0)).apply()
            return true
        }

        private const val JOB = 1

        /** MIUI and HyperOS abort a session that asks to install without the user; there the installer's window is always shown. */
        private val silent = Build.VERSION.SDK_INT >= 31 &&
            listOf(Build.MANUFACTURER, Build.BRAND).none { it.lowercase() in setOf("xiaomi", "redmi", "poco") }

        private fun commit(context: Context, apk: File, background: Boolean) {
            val installer = context.packageManager.packageInstaller
            val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
                setAppPackageName(context.packageName)
                if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(if (silent) PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED else PackageInstaller.SessionParams.USER_ACTION_REQUIRED)
            }
            val id = installer.createSession(params)
            // Written down before the commit: the install ends this process.
            if (background) prefs(context).edit().putInt("auto_session", id).commit()
            installer.openSession(id).use { session ->
                session.openWrite("porih.apk", 0, apk.length()).use { out ->
                    apk.inputStream().use { it.copyTo(out) }
                    session.fsync(out)
                }
                val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
                val intent = Intent(context, InstallReceiver::class.java)
                session.commit(PendingIntent.getBroadcast(context, id, intent, flags).intentSender)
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
    }
}

class UpdateJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        thread(name = "update-job") {
            try { Updater.autoInstall(applicationContext) } catch (_: Exception) { /* the next run tries again */ }
            jobFinished(params, false)
        }
        return true
    }

    override fun onStopJob(params: JobParameters) = false
}
