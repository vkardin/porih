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
 * not on the screen and there is no trip. Where the phone wants a confirmation, a notification leads
 * to the offer in the app.
 */
class Updater(private val activity: MainActivity) {
    private val prefs = activity.getSharedPreferences("update", Context.MODE_PRIVATE)
    private var offered: JSONObject? = null
    private var waitingForPermission = false
    @Volatile private var busy = false
    private var retried = false // the network is often not up yet in the first seconds

    private val fromStore: Boolean by lazy { fromStore(activity) }

    /** On opening the app at most every 6 hours; by hand always, and then the answer is told either way. */
    fun check(byHand: Boolean = false) {
        if (busy) return
        if (fromStore) { if (byHand) say(R.string.update_store); return }
        val now = System.currentTimeMillis()
        if (!byHand && TripService.running) return
        if (!byHand && now - prefs.getLong("checked_at", 0) < CHECK_EVERY_MS) {
            // Checked not long ago, perhaps in the background: offer what was found then, without the network.
            if (offered == null) cached(activity)?.let { if (wanted(it)) offer(it) }
            return
        }
        busy = true
        thread(name = "update-check") {
            try {
                val feed = latest(activity)
                if (feed != null && (byHand || wanted(feed))) activity.runOnUiThread { offer(feed) }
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

    /** Not postponed, and not about to install itself. */
    private fun wanted(feed: JSONObject) = !postponed(activity, feed) && !installsItself(activity, feed)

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
        // Without a question Android needs no permission either; with one, it has to be on first.
        if (!silent(activity) && !activity.packageManager.canRequestPackageInstalls()) {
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
        private const val JOB_EVERY_MS = 6 * 60 * 60 * 1000L

        fun prefs(c: Context) = c.getSharedPreferences("update", Context.MODE_PRIVATE)
        fun auto(c: Context) = prefs(c).getBoolean("auto", true)

        /** A newer version that fits this phone, or null. */
        private fun latest(c: Context): JSONObject? {
            val text = get(FEED).use { it.readBytes() }.decodeToString()
            val feed = newer(text)
            val p = prefs(c)
            p.edit().putLong("checked_at", System.currentTimeMillis()).putString("feed", text).apply()
            if (feed != null && p.getInt("seen", 0) != feed.getInt("versionCode")) {
                p.edit().putInt("seen", feed.getInt("versionCode")).putLong("seen_at", System.currentTimeMillis()).apply()
            }
            return feed
        }

        private fun cached(c: Context): JSONObject? = try { prefs(c).getString("feed", null)?.let(::newer) } catch (_: Exception) { null }

        private fun postponed(c: Context, feed: JSONObject) = prefs(c).getInt("postponed", 0) == feed.getInt("versionCode") &&
            System.currentTimeMillis() - prefs(c).getLong("postponed_at", 0) < 3 * DAY

        /** An app may update itself without a question wherever it came from; a refusal is remembered for the version. */
        private fun canInstallItself(c: Context, feed: JSONObject) = silent(c) && auto(c) && prefs(c).getInt("auto_failed", 0) != feed.getInt("versionCode")

        /** For two days a new version is trusted to install itself; after that it is offered when the app is opened. */
        private fun installsItself(c: Context, feed: JSONObject) =
            canInstallItself(c, feed) && System.currentTimeMillis() - prefs(c).getLong("seen_at", 0) < 2 * DAY

        private fun newer(text: String): JSONObject? {
            val feed = JSONObject(text)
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

        /** Four times a day while the app is closed: installs a new version or tells about it. */
        fun schedule(c: Context) {
            val jobs = c.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler
            if (!auto(c)) { jobs.cancel(JOB); return }
            if (jobs.getPendingJob(JOB)?.intervalMillis == JOB_EVERY_MS) return
            jobs.schedule(JobInfo.Builder(JOB, ComponentName(c, UpdateJob::class.java)).setPeriodic(JOB_EVERY_MS)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setRequiresBatteryNotLow(true).setPersisted(true).build())
        }

        internal fun autoInstall(c: Context) {
            if (fromStore(c) || !auto(c) || !free()) return
            val feed = latest(c) ?: return
            if (!canInstallItself(c, feed)) return tell(c, feed)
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
            cached(c)?.let { tell(c, it) }
            return true
        }

        /** This phone wants a confirmation: a notification, once per version, leads to the offer in the app. */
        private fun tell(c: Context, feed: JSONObject) {
            val code = feed.getInt("versionCode")
            if (prefs(c).getInt("told", 0) == code || postponed(c, feed)) return
            if (TripService.newVersion(c, feed.getString("version"))) prefs(c).edit().putInt("told", code).apply()
        }

        /** The phone refused to install without a question: remember it and, if the user is waiting, ask in the installer's window. */
        internal fun refused(c: Context, message: String?): Boolean {
            if (message == null || "INSTALL_FAILED_ABORTED" !in message || "Permission denied" !in message) return false
            if (!silent(c)) return false
            prefs(c).edit().putBoolean("silent_refused", true).apply()
            return true
        }

        internal fun askInWindow(c: Context) {
            val file = File(File(c.cacheDir, "updates"), "porih.apk")
            if (file.exists()) commit(c, file, false)
        }

        private const val JOB = 1

        /**
         * MIUI and HyperOS abort a session that asks to install without the user; there the installer's window
         * is always shown. Other firmware on the same phones updates like any Android.
         */
        private fun silent(c: Context) = Build.VERSION.SDK_INT >= 31 && !miui && !prefs(c).getBoolean("silent_refused", false)

        private val miui: Boolean by lazy {
            listOf(Build.MANUFACTURER, Build.BRAND).any { it.lowercase() in setOf("xiaomi", "redmi", "poco") } && try {
                val get = Class.forName("android.os.SystemProperties").getMethod("get", String::class.java)
                listOf("ro.miui.ui.version.name", "ro.mi.os.version.name").any { (get.invoke(null, it) as String).isNotEmpty() }
            } catch (_: Exception) { true }
        }

        private fun fromStore(c: Context): Boolean = try {
            (if (Build.VERSION.SDK_INT >= 30) c.packageManager.getInstallSourceInfo(c.packageName).installingPackageName
            else legacyInstaller(c)) == "com.android.vending"
        } catch (_: Exception) { false }

        @Suppress("DEPRECATION")
        private fun legacyInstaller(c: Context): String? = c.packageManager.getInstallerPackageName(c.packageName)

        private fun commit(context: Context, apk: File, background: Boolean) {
            val installer = context.packageManager.packageInstaller
            val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
                setAppPackageName(context.packageName)
                if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(if (silent(context)) PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED else PackageInstaller.SessionParams.USER_ACTION_REQUIRED)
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
