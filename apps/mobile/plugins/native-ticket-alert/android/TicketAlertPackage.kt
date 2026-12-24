package com.maintenance.platform.alert

import android.content.Intent
import android.os.Build
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.Promise
import com.facebook.react.uimanager.ViewManager

class TicketAlertPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(TicketAlertModule(context))
  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}

class TicketAlertModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "TicketAlertNative"
  @ReactMethod fun startTicket(ticketId: String, deadline: Double, title: String, body: String, promise: Promise) {
    try {
      val intent = Intent(reactApplicationContext, TicketAlertService::class.java).apply {
        action = TicketAlertService.ACTION_OFFER
        putExtra(TicketAlertService.EXTRA_TICKET_ID, ticketId)
        putExtra(TicketAlertService.EXTRA_DEADLINE, deadline.toLong())
        putExtra(TicketAlertService.EXTRA_TITLE, title)
        putExtra(TicketAlertService.EXTRA_BODY, body)
      }
      if (Build.VERSION.SDK_INT >= 26) reactApplicationContext.startForegroundService(intent)
      else reactApplicationContext.startService(intent)
      promise.resolve(true)
    } catch (error: Exception) { promise.reject("TICKET_ALERT_START_FAILED", error) }
  }
  @ReactMethod fun stopTicket(ticketId: String) { TicketAlertService.stopTicket(ticketId) }
  @ReactMethod fun stopAll() { TicketAlertService.stopAll() }
}
