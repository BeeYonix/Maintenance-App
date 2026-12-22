package com.maintenance.platform.alert

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager

class TicketAlertPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(TicketAlertModule(context))
  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}

class TicketAlertModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "TicketAlertNative"
  @ReactMethod fun stopTicket(ticketId: String) { TicketAlertService.stopTicket(ticketId) }
  @ReactMethod fun stopAll() { TicketAlertService.stopAll() }
}
