package io.github.vkardin.porih

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import android.widget.Toast

/** The system installer reports here; when it needs the user's confirmation, its screen is opened. */
class InstallReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) {
            // Updated by hand: the install closed the app, a notification leads back.
            val p = Updater.prefs(context)
            val byHand = System.currentTimeMillis() - p.getLong("by_hand_at", 0) < 10 * 60_000L
            p.edit().remove("by_hand_at").remove("auto_session").remove("auto_failed").apply()
            TripService.clearVersion(context)
            if (byHand) TripService.updated(context)
            try { Updater.schedule(context) } catch (_: Exception) { /* scheduled when the app is opened */ }
            return
        }
        val session = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -2)
        when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                if (Updater.autoFailed(context, session)) return
                val confirm = if (Build.VERSION.SDK_INT >= 33) {
                    intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
                } else {
                    @Suppress("DEPRECATION")
                    intent.getParcelableExtra(Intent.EXTRA_INTENT)
                }
                confirm?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)?.let(context::startActivity)
            }
            PackageInstaller.STATUS_SUCCESS -> Unit
            else -> {
                val msg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "install failed"
                val refused = Updater.refused(context, msg)
                if (Updater.autoFailed(context, session)) return
                if (refused) {
                    try { return Updater.askInWindow(context) } catch (_: Exception) { /* told below */ }
                }
                Toast.makeText(context, context.getString(R.string.update_failed, msg), Toast.LENGTH_LONG).show()
            }
        }
    }
}
