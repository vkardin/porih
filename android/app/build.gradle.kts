plugins {
    id("com.android.application")
}

android {
    namespace = "io.github.vkardin.porih"
    compileSdk {
        version = release(37)
    }

    defaultConfig {
        applicationId = "io.github.vkardin.porih"
        minSdk = 26
        targetSdk = 37
        versionCode = 11
        versionName = "1.1.0"
    }

    // Release signing comes from the environment (CI secrets); without it the
    // release build is signed with the debug key so it can be tried locally.
    val keystore = System.getenv("PORIH_KEYSTORE_FILE")?.let(::file)?.takeIf { it.exists() }
    signingConfigs {
        if (keystore != null) {
            create("release") {
                storeFile = keystore
                storePassword = System.getenv("PORIH_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("PORIH_KEY_ALIAS")
                keyPassword = System.getenv("PORIH_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
            proguardFiles("proguard-rules.pro")
            optimization {
                enable = true
            }
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

// The whole interface is the web app in ../web, shipped as assets in web/.
abstract class CopyWeb : DefaultTask() {
    @get:InputFiles
    abstract val web: ConfigurableFileCollection

    @get:OutputDirectory
    abstract val outputDir: DirectoryProperty

    @TaskAction
    fun copy() {
        val target = outputDir.get().asFile.resolve("web")
        target.deleteRecursively()
        web.files.forEach { root ->
            root.walkTopDown().filter { it.isFile && !it.path.contains("/test/") }.forEach {
                it.copyTo(target.resolve(it.relativeTo(root)), overwrite = true)
            }
        }
    }
}

val copyWeb = tasks.register<CopyWeb>("copyWeb") {
    web.from(rootProject.file("../web"))
}

androidComponents {
    onVariants { variant ->
        variant.sources.assets?.addGeneratedSourceDirectory(copyWeb, CopyWeb::outputDir)
    }
}

base {
    archivesName.set("porih-${android.defaultConfig.versionName}")
}
