// Compile-only: just enough of Android for AudioDecoder.kt and Quran.kt to compile. Nothing here is ever called.
package android.content

class AssetManager { fun open(name: String): java.io.InputStream = error("stub") }
class Context { val assets: AssetManager get() = error("stub") }
