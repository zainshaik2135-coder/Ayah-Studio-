plugins { id("com.android.library") }

// AI Captions for the Unity app. src/synced = the aligner app's own files, copied by build-aar.sh (never edit them
// here: one source of truth = Tools/v3-aligner-app). src/main = the Unity side only (service, bridge, surah finder).
android {
    namespace = "com.ayahstudio.aligner.unity"
    compileSdk = 36
    defaultConfig { minSdk = 26; consumerProguardFiles("consumer-rules.pro") }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    sourceSets["main"].apply {
        kotlin.directories.add("src/synced/kotlin")
        assets.directories.add("src/synced/assets")
    }
}

dependencies {
    // not packed into the AAR: the Unity build adds both (Assets/Editor/AlignerGradleDependencies.cs, same versions)
    compileOnly("com.microsoft.onnxruntime:onnxruntime-android:1.32.0")
    testImplementation("com.microsoft.onnxruntime:onnxruntime:1.32.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}

tasks.withType<Test>().configureEach { testLogging { showStandardStreams = true; exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL } }
