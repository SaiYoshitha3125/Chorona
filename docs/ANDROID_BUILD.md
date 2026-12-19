# Building the Open-Source Chorona Android App (Capacitor)

Chorona ships a ready-to-build [Capacitor](https://capacitorjs.com) (MIT) configuration in `capacitor.config.ts` so anyone can package the static PWA build into an offline Android APK/AAB with zero proprietary SDKs or telemetry.

## Prerequisites
- Node.js 20+
- Android Studio + Android SDK (API 34+)
- JDK 17+

## Build Steps
1. Build the optimized production web bundle:
   ```bash
   npm run build
   ```
2. Install the optional Capacitor CLI & Android platform locally:
   ```bash
   npm install --save-dev @capacitor/cli @capacitor/android
   ```
3. Initialize the native Android project and sync `dist/`:
   ```bash
   npx cap add android
   npx cap sync android
   ```
4. Open in Android Studio or build a release APK directly via Gradle:
   ```bash
   npx cap open android
   # or from android/:
   ./gradlew assembleRelease
   ```

## Required Android Manifest Permissions (optional features)
Add only the permissions you need in `android/app/src/main/AndroidManifest.xml`:
- `android.permission.CAMERA` (camera capture)
- `android.permission.RECORD_AUDIO` (voiceover & mic recording)
- `android.permission.READ_MEDIA_VIDEO`, `READ_MEDIA_IMAGES`, `READ_MEDIA_AUDIO` (importing device files)

`capacitor.config.ts` sets `server.androidScheme = 'https'` so WebGL2, WebCodecs, OPFS, and AudioWorklet execute in a secure context inside Android System WebView.
