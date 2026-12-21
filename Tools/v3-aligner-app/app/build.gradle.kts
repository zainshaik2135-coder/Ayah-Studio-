plugins { id("com.android.application") }

// Offline Quran aligner test app: Tajweed-v2 (default, Apache-2.0) or ASR-2.0 speech model (int8 ONNX) on the phone.
// No internet permission, no SDK, nothing leaves the device.
android {
    namespace = "com.ayahstudio.aligner"
    compileSdk = 36
    defaultConfig {
        applicationId = "com.ayahstudio.aligner"
        minSdk = 26
        targetSdk = 36
        versionCode = 28
        versionName = "0.28"
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a") }
    }
    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("debug")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    androidResources { noCompress += listOf("onnx", "bin", "json", "ttf") }
}

dependencies {
    implementation("com.microsoft.onnxruntime:onnxruntime-android:1.32.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")
    implementation("androidx.media3:media3-exoplayer:1.8.0")
    implementation("androidx.media3:media3-ui:1.8.0")
}
