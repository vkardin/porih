package io.github.vkardin.porih

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import org.json.JSONObject
import java.lang.ref.WeakReference
import java.util.Locale

/** The phone's position: satellites first; the network only while they are silent. */
class Locator(private val context: Context, private val onFix: (Location) -> Unit) {
    private val manager = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
    private var running = false
    private var gpsAt = 0L

    private val listener = object : LocationListener {
        override fun onLocationChanged(l: Location) {
            if (l.provider == LocationManager.GPS_PROVIDER) gpsAt = SystemClock.elapsedRealtime()
            else if (SystemClock.elapsedRealtime() - gpsAt < 6000) return
            onFix(l)
        }
        override fun onProviderEnabled(provider: String) = Unit
        override fun onProviderDisabled(provider: String) = Unit
        @Deprecated("Called before Android 10")
        override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) = Unit
    }

    @SuppressLint("MissingPermission")
    fun start() {
        if (running || !allowed(context)) return
        running = true
        for ((provider, every) in listOf(LocationManager.GPS_PROVIDER to 1000L, LocationManager.NETWORK_PROVIDER to 5000L)) {
            try {
                if (provider !in manager.allProviders) continue
                manager.getLastKnownLocation(provider)?.takeIf { System.currentTimeMillis() - it.time < 120_000 }?.let(onFix)
                manager.requestLocationUpdates(provider, every, 0f, listener, Looper.getMainLooper())
            } catch (_: Exception) {
                // Only the rough position is allowed, or the provider is gone: the other one goes on.
            }
        }
    }

    fun stop() {
        if (!running) return
        running = false
        manager.removeUpdates(listener)
    }

    companion object {
        fun allowed(c: Context) = c.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
            c.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
    }
}

/** Voice prompts: other sound gets quieter for a moment, as with any navigator. */
class Voice(context: Context) {
    private val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private val attributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()
    private val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK).setAudioAttributes(attributes).build()
    private var ready = false
    private var waiting: Pair<String, String>? = null
    private val tts: TextToSpeech = TextToSpeech(context) { status ->
        ready = status == TextToSpeech.SUCCESS
        if (ready) waiting?.let { say(it.first, it.second) }
        waiting = null
    }

    fun say(text: String, lang: String) {
        if (!ready) { waiting = text to lang; return }
        tts.setAudioAttributes(attributes)
        tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(id: String?) = Unit
            override fun onDone(id: String?) { audio.abandonAudioFocusRequest(focus) }
            @Deprecated("Replaced by the version with a code")
            override fun onError(id: String?) { audio.abandonAudioFocusRequest(focus) }
        })
        val locale = Locale.forLanguageTag(when (lang) { "ru" -> "ru-RU"; "en" -> "en-GB"; else -> "uk-UA" })
        if (tts.isLanguageAvailable(locale) >= TextToSpeech.LANG_AVAILABLE) tts.language = locale
        audio.requestAudioFocus(focus)
        tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "porih")
    }

    fun hush() { if (ready) tts.stop() }
    fun close() = tts.shutdown()
}

/** Keeps the trip going behind another app: the position, the voice and a notification with the next turn. */
class TripService : Service() {
    private val handler = Handler(Looper.getMainLooper())
    private var wake: PowerManager.WakeLock? = null
    private val tick = object : Runnable {
        override fun run() {
            MainActivity.current?.get()?.js("window.porih && window.porih.tick()")
            handler.postDelayed(this, 1500)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        channels(this)
        try {
            val n = notification(this)
            if (Build.VERSION.SDK_INT >= 29) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION) else startForeground(ID, n)
        } catch (_: Exception) {
            stopSelf()
            return START_NOT_STICKY
        }
        if (wake == null) {
            wake = (getSystemService(Context.POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "porih:trip").apply { acquire(6 * 60 * 60 * 1000L) }
            handler.post(tick)
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        handler.removeCallbacks(tick)
        wake?.let { if (it.isHeld) it.release() }
        wake = null
        super.onDestroy()
    }

    companion object {
        private const val ID = 1
        private const val TRIP = "trip"
        private const val RAID = "raid"
        private const val UPDATES = "updates"
        internal var running = false
            private set

        fun state(c: Context): JSONObject = try {
            JSONObject(c.getSharedPreferences("trip", Context.MODE_PRIVATE).getString("state", null) ?: "{}")
        } catch (_: Exception) { JSONObject() }

        /** The page tells what is next; the notification, the widget and the tile show it. */
        fun update(c: Context, json: String) {
            c.getSharedPreferences("trip", Context.MODE_PRIVATE).edit().putString("state", json).apply()
            val on = state(c).optBoolean("on")
            val intent = Intent(c, TripService::class.java)
            if (on && !running && Locator.allowed(c)) {
                try { c.startForegroundService(intent); running = true } catch (_: Exception) { /* the app is already behind: the trip goes on while it is open */ }
            } else if (on && running) {
                (c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(ID, notification(c))
            } else if (!on && running) {
                stop(c)
            }
            NextWidget.refresh(c)
        }

        fun stop(c: Context) { running = false; c.stopService(Intent(c, TripService::class.java)) }

        private fun channels(c: Context) {
            val m = c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            m.createNotificationChannel(NotificationChannel(TRIP, c.getString(R.string.channel_trip), NotificationManager.IMPORTANCE_LOW))
            m.createNotificationChannel(NotificationChannel(RAID, c.getString(R.string.channel_raid), NotificationManager.IMPORTANCE_HIGH))
        }

        fun open(c: Context, what: String? = null): PendingIntent = PendingIntent.getActivity(c, what.hashCode(),
            Intent(c, MainActivity::class.java).setAction(Intent.ACTION_MAIN).putExtra("press", what).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

        private fun press(c: Context, what: String) = PendingIntent.getBroadcast(c, what.hashCode(),
            Intent(c, PressReceiver::class.java).setAction(what), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

        private fun notification(c: Context): Notification {
            val s = state(c)
            return Notification.Builder(c, TRIP).setSmallIcon(R.drawable.ic_trip).setContentTitle(s.optString("title")).setContentText(s.optString("text"))
                .setStyle(Notification.BigTextStyle().bigText(listOf(s.optString("text"), s.optString("door")).filter { it.isNotEmpty() }.distinct().joinToString("\n")))
                .setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false).setCategory(Notification.CATEGORY_NAVIGATION).setVisibility(Notification.VISIBILITY_PUBLIC)
                .setColor(0xFF2F6FE8.toInt()).setContentIntent(open(c))
                .addAction(Notification.Action.Builder(null, s.optString("done", "OK"), press(c, "done")).build())
                .addAction(Notification.Action.Builder(null, c.getString(R.string.trip_stop), press(c, "stop")).build())
                .build()
        }

        fun updated(c: Context) {
            channels(c)
            (c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(3, Notification.Builder(c, TRIP).setSmallIcon(R.drawable.ic_trip)
                .setContentTitle(c.getString(R.string.updated_title, BuildConfig.VERSION_NAME)).setContentText(c.getString(R.string.updated_text)).setAutoCancel(true).setContentIntent(open(c)).build())
        }

        /** A version waits for a confirmation. False when notifications are off: then the app offers it when opened. */
        fun newVersion(c: Context, version: String): Boolean {
            val m = c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (!m.areNotificationsEnabled()) return false
            m.createNotificationChannel(NotificationChannel(UPDATES, c.getString(R.string.channel_updates), NotificationManager.IMPORTANCE_LOW))
            m.notify(4, Notification.Builder(c, UPDATES).setSmallIcon(R.drawable.ic_trip).setContentTitle(c.getString(R.string.update_title, version))
                .setContentText(c.getString(R.string.update_notice)).setAutoCancel(true).setContentIntent(open(c)).build())
            return true
        }

        fun clearVersion(c: Context) = (c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(4)

        fun alert(c: Context, title: String, text: String) {
            channels(c)
            (c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(2, Notification.Builder(c, RAID).setSmallIcon(R.drawable.ic_trip)
                .setContentTitle(title).setContentText(text).setAutoCancel(true).setTimeoutAfter(30 * 60_000L).setCategory(Notification.CATEGORY_ALARM).setContentIntent(open(c)).build())
        }
    }
}

/** Buttons of the notification. */
class PressReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val what = intent.action?.takeIf { it == "done" || it == "stop" } ?: return
        val activity = MainActivity.current?.get()
        if (activity != null) activity.press(what) else if (what == "stop") TripService.stop(context)
    }
}
