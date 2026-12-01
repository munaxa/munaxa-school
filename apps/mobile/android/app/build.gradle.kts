import java.io.FileInputStream
import java.util.Properties

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// Store signing. The owner's upload key is NOT in this repository: a release build reads
// android/key.properties (gitignored, see android/key.properties.example) or the
// MUNAXA_ANDROID_* environment variables a CI secret store provides. Without either, release
// builds are produced UNSIGNED, so they can never be uploaded with a stand-in key by mistake.
val keyProperties = Properties().apply {
    val file = rootProject.file("key.properties")
    if (file.exists()) FileInputStream(file).use { load(it) }
}
fun signingValue(property: String, env: String): String? =
    keyProperties.getProperty(property) ?: System.getenv(env)
val releaseStoreFile = signingValue("storeFile", "MUNAXA_ANDROID_KEYSTORE")
val hasReleaseKey = releaseStoreFile != null &&
    signingValue("storePassword", "MUNAXA_ANDROID_KEYSTORE_PASSWORD") != null &&
    signingValue("keyAlias", "MUNAXA_ANDROID_KEY_ALIAS") != null &&
    signingValue("keyPassword", "MUNAXA_ANDROID_KEY_PASSWORD") != null

android {
    namespace = "com.munaxa.munaxa_mobile"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        // firebase_auth and flutter_secure_storage need API 23 or later.
        minSdk = maxOf(flutter.minSdkVersion, 23)
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    // One codebase, three store apps. Build one with its entry point, for example:
    //   flutter build appbundle --flavor teacher -t lib/main_teacher.dart
    flavorDimensions += "audience"
    productFlavors {
        create("parent") {
            dimension = "audience"
            applicationId = "com.munaxa.parent"
            manifestPlaceholders["munaxaAppName"] = "Munaxa Parent"
            manifestPlaceholders["munaxaSignInScheme"] = "com.munaxa.parent"
        }
        create("student") {
            dimension = "audience"
            applicationId = "com.munaxa.student"
            manifestPlaceholders["munaxaAppName"] = "Munaxa Student"
            manifestPlaceholders["munaxaSignInScheme"] = "com.munaxa.student"
        }
        create("teacher") {
            dimension = "audience"
            applicationId = "com.munaxa.teacher"
            manifestPlaceholders["munaxaAppName"] = "Munaxa Teacher"
            // Matches the app's default MUNAXA_SIGN_IN_RETURN (com.munaxa.teacher://signed-in).
            manifestPlaceholders["munaxaSignInScheme"] = "com.munaxa.teacher"
        }
        // Munaxa Driver: shares the bus location during a trip. Its location permissions live in
        // src/driver/AndroidManifest.xml, so the other apps never ask for location.
        create("driver") {
            dimension = "audience"
            applicationId = "com.munaxa.driver"
            manifestPlaceholders["munaxaAppName"] = "Munaxa Driver"
            manifestPlaceholders["munaxaSignInScheme"] = "com.munaxa.driver"
        }
    }

    signingConfigs {
        if (hasReleaseKey) {
            create("release") {
                storeFile = file(releaseStoreFile!!)
                storePassword = signingValue("storePassword", "MUNAXA_ANDROID_KEYSTORE_PASSWORD")
                keyAlias = signingValue("keyAlias", "MUNAXA_ANDROID_KEY_ALIAS")
                keyPassword = signingValue("keyPassword", "MUNAXA_ANDROID_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            signingConfig = if (hasReleaseKey) signingConfigs.getByName("release") else null
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}
