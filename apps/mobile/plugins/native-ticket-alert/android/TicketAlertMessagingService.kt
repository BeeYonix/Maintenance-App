package com.maintenance.platform.alert

import android.content.Intent
import android.os.Build
import com.google.firebase.messaging.RemoteMessage
import expo.modules.notifications.service.ExpoFirebaseMessagingService

class TicketAlertMessagingService : ExpoFirebaseMessagingService() {
  override fun onMessageReceived(message: RemoteMessage) {
    val data = message.data
    val ticketId = data["ticketId"] ?: return super.onMessageReceived(message)
    when (data["alertKind"]) {
      "technician-offer" -> {
        val deadline = data["deadlineAt"]?.let {
          try { java.time.Instant.parse(it).toEpochMilli() } catch (_: Exception) { 0L }
        } ?: 0L
        if (deadline <= System.currentTimeMillis()) return
        val intent = Intent(this, TicketAlertService::class.java).apply {
          action = TicketAlertService.ACTION_OFFER
          putExtra(TicketAlertService.EXTRA_TICKET_ID, ticketId)
          putExtra(TicketAlertService.EXTRA_DEADLINE, deadline)
          putExtra(TicketAlertService.EXTRA_TITLE, data["title"] ?: "New maintenance ticket")
          putExtra(TicketAlertService.EXTRA_BODY, data["body"] ?: "Tap to accept the ticket")
        }
        try {
          if (Build.VERSION.SDK_INT >= 26) startForegroundService(intent) else startService(intent)
        } catch (_: Exception) {
          TicketAlertService.showFallback(this, ticketId, data["title"] ?: "New maintenance ticket", data["body"] ?: "Tap to accept the ticket")
        }
      }
      "technician-stop" -> {
        val beforeDeadline = data["stopBeforeDeadlineAt"]?.let {
          try { java.time.Instant.parse(it).toEpochMilli() } catch (_: Exception) { Long.MAX_VALUE }
        } ?: Long.MAX_VALUE
        TicketAlertService.stopTicket(ticketId, beforeDeadline)
        if (beforeDeadline == Long.MAX_VALUE) TicketAlertService.cancelFallback(this, ticketId)
      }
      else -> super.onMessageReceived(message)
    }
  }
}
