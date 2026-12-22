const fs = require('node:fs');
const path = require('node:path');
const { withAndroidManifest, withMainApplication, withAppBuildGradle, withDangerousMod } = require('expo/config-plugins');

module.exports = function withNativeTicketAlert(config) {
  config = withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    manifest['uses-permission'] ??= [];
    if (!manifest['uses-permission'].some((p) => p.$['android:name'] === 'android.permission.FOREGROUND_SERVICE')) {
      manifest['uses-permission'].push({ $: { 'android:name': 'android.permission.FOREGROUND_SERVICE' } });
    }
    const app = manifest.application[0];
    app.service ??= [];
    app.service.push({ $: { 'android:name': 'expo.modules.notifications.service.ExpoFirebaseMessagingService', 'tools:node': 'remove' } });
    app.service.push({ $: { 'android:name': 'com.maintenance.platform.alert.TicketAlertMessagingService', 'android:exported': 'false' }, 'intent-filter': [{ action: [{ $: { 'android:name': 'com.google.firebase.MESSAGING_EVENT' } }] }] });
    app.service.push({ $: { 'android:name': 'com.maintenance.platform.alert.TicketAlertService', 'android:exported': 'false', 'android:foregroundServiceType': 'shortService' } });
    return mod;
  });
  config = withMainApplication(config, (mod) => {
    if (!mod.modResults.contents.includes('TicketAlertPackage()')) {
      mod.modResults.contents = mod.modResults.contents.replace('import android.app.Application', 'import com.maintenance.platform.alert.TicketAlertPackage\nimport android.app.Application').replace('// add(MyReactNativePackage())', 'add(TicketAlertPackage())');
    }
    return mod;
  });
  config = withAppBuildGradle(config, (mod) => {
    // SDK 58 selects Build Tools 37, which is unavailable on the local build host.
    // Android platform 37 compiles with the installed 36.1 build tools.
    mod.modResults.contents = mod.modResults.contents.replace('buildToolsVersion rootProject.ext.buildToolsVersion', 'buildToolsVersion "36.1.0"');
    if (!mod.modResults.contents.includes("implementation 'com.google.firebase:firebase-messaging:25.0.1'")) {
      mod.modResults.contents = mod.modResults.contents.replace('dependencies {', "dependencies {\n    implementation 'com.google.firebase:firebase-messaging:25.0.1'");
    }
    return mod;
  });
  return withDangerousMod(config, ['android', async (mod) => {
    const root = mod.modRequest.platformProjectRoot;
    const target = path.join(root, 'app/src/main/java/com/maintenance/platform/alert');
    fs.mkdirSync(target, { recursive: true });
    for (const name of ['TicketAlertMessagingService.kt', 'TicketAlertService.kt', 'TicketAlertPackage.kt']) {
      fs.copyFileSync(path.join(__dirname, 'android', name), path.join(target, name));
    }
    const raw = path.join(root, 'app/src/main/res/raw');
    fs.mkdirSync(raw, { recursive: true });
    fs.copyFileSync(path.join(__dirname, '../../assets/ticket-alert.wav'), path.join(raw, 'ticket_alert.wav'));
    return mod;
  }]);
};
