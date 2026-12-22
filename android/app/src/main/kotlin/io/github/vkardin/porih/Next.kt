package io.github.vkardin.porih

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import android.view.View
import android.widget.RemoteViews

/** The next stop on the home screen: the address, the door, the time and the power there. */
class NextWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = refresh(context)

    companion object {
        fun refresh(c: Context) {
            val m = AppWidgetManager.getInstance(c) ?: return
            val ids = m.getAppWidgetIds(ComponentName(c, NextWidget::class.java))
            if (ids.isEmpty()) return
            val s = TripService.state(c)
            val addr = s.optString("addr")
            val views = RemoteViews(c.packageName, R.layout.widget_next).apply {
                setTextViewText(R.id.addr, addr.ifEmpty { s.optString("none", c.getString(R.string.app_name)) })
                setTextViewText(R.id.door, s.optString("door"))
                setViewVisibility(R.id.door, if (s.optString("door").isEmpty()) View.GONE else View.VISIBLE)
                setTextViewText(R.id.info, listOf(s.optString("eta"), s.optString("power")).filter { it.isNotEmpty() }.joinToString(" · "))
                setViewVisibility(R.id.go, if (addr.isEmpty()) View.GONE else View.VISIBLE)
                setOnClickPendingIntent(R.id.root, TripService.open(c))
                setOnClickPendingIntent(R.id.go, TripService.open(c, "go"))
            }
            m.updateAppWidget(ids, views)
        }
    }
}

/** The tile in quick settings: the next address, a tap starts the way there. */
class NextTile : TileService() {
    override fun onStartListening() {
        val s = TripService.state(this)
        qsTile?.apply {
            label = s.optString("addr").ifEmpty { getString(R.string.app_name) }
            state = if (s.optString("addr").isEmpty()) Tile.STATE_INACTIVE else Tile.STATE_ACTIVE
            updateTile()
        }
    }

    @Suppress("DEPRECATION")
    override fun onClick() {
        val what = if (TripService.state(this).optString("addr").isEmpty()) null else "go"
        if (Build.VERSION.SDK_INT >= 34) startActivityAndCollapse(TripService.open(this, what))
        else startActivityAndCollapse(Intent(this, MainActivity::class.java).putExtra("press", what).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
}
