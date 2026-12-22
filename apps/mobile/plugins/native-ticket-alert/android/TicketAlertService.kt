package com.maintenance.platform.alert

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import androidx.core.app.NotificationCompat
import com.maintenance.platform.R

class TicketAlertService : Service() {
  companion object {
    const val ACTION_OFFER = "com.maintenance.platform.alert.OFFER"
    const val EXTRA_TICKET_ID = "ticketId"
    const val EXTRA_DEADLINE = "deadline"
    const val EXTRA_TITLE = "title"
    const val EXTRA_BODY = "body"
    private const val CHANNEL_ID = "TicketBuzzerService"
    private const val NOTIFICATION_ID = 23001
    @Volatile private var instance: TicketAlertService? = null

    fun stopTicket(ticketId: String, beforeDeadline: Long = Long.MAX_VALUE) { instance?.runOnMain { if (currentTicketId == ticketId && currentDeadline < beforeDeadline) stopAlert() } }
    fun stopAll() { instance?.runOnMain { stopAlert() } }
    fun cancelFallback(context: Context, ticketId: String) {
      (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(ticketId.hashCode())
    }

    fun showFallback(context: Context, ticketId: String, title: String, body: String) {
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      val channel = NotificationChannel("TicketAlertsV2", "New maintenance tickets", NotificationManager.IMPORTANCE_HIGH).apply {
        enableVibration(true)
        setSound(Uri.parse("android.resource://${context.packageName}/raw/ticket_alert_notification"), AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).build())
      }
      manager.createNotificationChannel(channel)
      try { manager.notify(ticketId.hashCode(), NotificationCompat.Builder(context, channel.id)
        .setSmallIcon(R.mipmap.ic_launcher).setContentTitle(title).setContentText(body).setAutoCancel(true)
        .setContentIntent(openTicket(context, ticketId)).build()) } catch (_: SecurityException) { }
    }

    private fun openTicket(context: Context, ticketId: String): PendingIntent {
      val intent = Intent(Intent.ACTION_VIEW, Uri.parse("maintenance://?ticketId=$ticketId")).apply {
        setPackage(context.packageName)
        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
      }
      return PendingIntent.getActivity(context, ticketId.hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
  }

  private val handler = Handler(Looper.getMainLooper())
  private var player: MediaPlayer? = null
  private var currentTicketId: String? = null
  private var currentDeadline = 0L
  private var stopRunnable: Runnable? = null
  private fun runOnMain(block: TicketAlertService.() -> Unit) { handler.post { block() } }

  override fun onCreate() { super.onCreate(); instance = this }
  override fun onBind(intent: Intent?): IBinder? = null
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action != ACTION_OFFER) return START_NOT_STICKY
    val ticketId = intent.getStringExtra(EXTRA_TICKET_ID) ?: return START_NOT_STICKY
    val deadline = intent.getLongExtra(EXTRA_DEADLINE, 0L)
    if (deadline <= System.currentTimeMillis()) { stopSelf(); return START_NOT_STICKY }
    stopSound()
    currentTicketId = ticketId
    currentDeadline = deadline
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    manager.createNotificationChannel(NotificationChannel(CHANNEL_ID, "Active ticket buzzer", NotificationManager.IMPORTANCE_LOW))
    val notification = NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(R.mipmap.ic_launcher)
      .setContentTitle(intent.getStringExtra(EXTRA_TITLE) ?: "New maintenance ticket")
      .setContentText(intent.getStringExtra(EXTRA_BODY) ?: "Tap to accept the ticket")
      .setContentIntent(openTicket(this, ticketId)).setOngoing(true).setPriority(NotificationCompat.PRIORITY_HIGH).build()
    try {
      if (Build.VERSION.SDK_INT >= 34) startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE)
      else startForeground(NOTIFICATION_ID, notification)
    } catch (_: Exception) {
      showFallback(this, ticketId, intent.getStringExtra(EXTRA_TITLE) ?: "New maintenance ticket", intent.getStringExtra(EXTRA_BODY) ?: "Tap to accept the ticket")
      stopSelf()
      return START_NOT_STICKY
    }
    try {
      player = MediaPlayer().apply {
        setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
        resources.openRawResourceFd(R.raw.ticket_alert).use { sound -> setDataSource(sound.fileDescriptor, sound.startOffset, sound.length) }
        isLooping = true
        prepare()
        start()
      }
      val vibrator = getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
      if (Build.VERSION.SDK_INT >= 26) vibrator.vibrate(VibrationEffect.createWaveform(longArrayOf(0, 450, 250, 450, 900), 0))
      else @Suppress("DEPRECATION") vibrator.vibrate(longArrayOf(0, 450, 250, 450, 900), 0)
    } catch (_: Exception) { showFallback(this, ticketId, notification.extras.getString("android.title") ?: "New maintenance ticket", notification.extras.getString("android.text") ?: "Tap to accept") }
    stopRunnable = Runnable { stopAlert() }.also { handler.postDelayed(it, (deadline - System.currentTimeMillis()).coerceAtMost(60_000L).coerceAtLeast(1L)) }
    return START_NOT_STICKY
  }

  private fun stopSound() {
    stopRunnable?.let(handler::removeCallbacks)
    stopRunnable = null
    player?.run { try { stop() } catch (_: Exception) { }; release() }
    player = null
    (getSystemService(Context.VIBRATOR_SERVICE) as Vibrator).cancel()
  }
  private fun stopAlert() { stopSound(); currentTicketId = null; currentDeadline = 0L; stopForeground(STOP_FOREGROUND_REMOVE); stopSelf() }
  override fun onDestroy() { stopSound(); if (instance === this) instance = null; super.onDestroy() }
  override fun onTimeout(startId: Int, fgsType: Int) { stopAlert() }
}
