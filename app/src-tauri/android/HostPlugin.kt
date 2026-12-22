package io.github.ohavs.hebrewpdf

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.os.Environment
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintDocumentInfo
import android.print.PrintManager
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.provider.Settings
import android.view.HapticFeedbackConstants
import android.webkit.MimeTypeMap
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import app.tauri.PermissionState
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.io.IOException
import kotlin.concurrent.thread

@InvokeArg
class PathArgs {
  lateinit var path: String
}

@InvokeArg
class PrintArgs {
  lateinit var path: String
  var color: Boolean = true
  var duplex: Boolean = false
  var landscape: Boolean = false
}

@InvokeArg
class BackArgs {
  var on: Boolean = false
}

@InvokeArg
class BarsArgs {
  lateinit var color: String
  var dark: Boolean = false
}

private const val STORAGE = "storage"
private const val READING = "reading"

/** Opened only to be asked which app should open PDF files. */
private const val SAMPLE = "choose-pdf-app"
private const val EMPTY_PDF = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n" +
  "2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj\n" +
  "trailer<</Root 1 0 R>>\n%%EOF\n"

/** The Android half of `files.rs` and `updates.rs`. */
@TauriPlugin(permissions = [
  Permission(strings = [Manifest.permission.WRITE_EXTERNAL_STORAGE], alias = STORAGE),
  Permission(strings = [Manifest.permission.READ_EXTERNAL_STORAGE], alias = READING),
])
class HostPlugin(private val activity: Activity) : Plugin(activity) {
  /** A file another app sent, until the interface asks for it. */
  private var waiting: Uri? = null

  init {
    // Opening the app from the recents screen repeats the intent that first
    // started it; that file was already opened.
    val intent = activity.intent
    if (intent != null && intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0) waiting = fileIn(intent)
  }

  override fun onNewIntent(intent: Intent) {
    fileIn(intent)?.let { waiting = it }
  }

  private fun fileIn(intent: Intent): Uri? = when (intent.action) {
    Intent.ACTION_VIEW -> intent.data
    @Suppress("DEPRECATION")
    Intent.ACTION_SEND -> intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
    else -> null
  }?.takeIf { it.scheme == "content" && it.lastPathSegment != "$SAMPLE.pdf" }

  /** Run off the main thread, reporting any failure. */
  private fun background(invoke: Invoke, work: () -> JSObject) {
    thread {
      try {
        invoke.resolve(work())
      } catch (e: Exception) {
        invoke.reject(e.toString())
      }
    }
  }

  @Command
  fun takeOpened(invoke: Invoke) {
    val uri = waiting
    waiting = null
    background(invoke) {
      val result = JSObject()
      if (uri != null) {
        val resolver = activity.contentResolver
        val name = resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
          if (it.moveToFirst()) it.getString(0) else null
        }
        val copy = File(activity.cacheDir, "opened.pdf")
        val input = resolver.openInputStream(uri) ?: throw IOException("cannot read $uri")
        input.use { from -> copy.outputStream().use { from.copyTo(it) } }
        result.put("path", copy.path)
        if (name != null) result.put("name", name)
      }
      result
    }
  }

  @Command
  fun saveToDownloads(invoke: Invoke) {
    // Only versions before Android 10 ask for permission to add a download
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q && getPermissionState(STORAGE) != PermissionState.GRANTED) {
      requestPermissionForAlias(STORAGE, invoke, "storageAnswered")
    } else {
      save(invoke)
    }
  }

  @PermissionCallback
  fun storageAnswered(invoke: Invoke) {
    if (getPermissionState(STORAGE) == PermissionState.GRANTED) save(invoke) else invoke.reject("storage permission denied")
  }

  private fun save(invoke: Invoke) {
    val file = File(invoke.parseArgs(PathArgs::class.java).path)
    background(invoke) {
      val name = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) addToDownloads(file) else copyToDownloads(file)
      JSObject().apply { put("name", name) }
    }
  }

  @androidx.annotation.RequiresApi(Build.VERSION_CODES.Q)
  private fun addToDownloads(file: File): String {
    val resolver = activity.contentResolver
    val values = ContentValues().apply {
      put(MediaStore.MediaColumns.DISPLAY_NAME, file.name)
      put(MediaStore.MediaColumns.MIME_TYPE, mimeType(file))
      put(MediaStore.MediaColumns.IS_PENDING, 1)
    }
    val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: throw IOException("cannot add a download")
    try {
      val output = resolver.openOutputStream(uri) ?: throw IOException("cannot write the download")
      output.use { to -> file.inputStream().use { it.copyTo(to) } }
      resolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
    } catch (e: Exception) {
      resolver.delete(uri, null, null)
      throw e
    }
    // The system adds a number when the name is taken
    return resolver.query(uri, arrayOf(MediaStore.MediaColumns.DISPLAY_NAME), null, null, null)?.use {
      if (it.moveToFirst()) it.getString(0) else null
    } ?: file.name
  }

  @Suppress("DEPRECATION")
  private fun copyToDownloads(file: File): String {
    val dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
    dir.mkdirs()
    val target = generateSequence(0) { it + 1 }
      .map { n -> File(dir, if (n == 0) file.name else "${file.nameWithoutExtension} ($n).${file.extension}") }
      .first { !it.exists() }
    file.copyTo(target)
    return target.name
  }

  /** Since Android 11 this is a switch in the system's settings; before it, an ordinary question. */
  private fun seesFiles(): Boolean =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) Environment.isExternalStorageManager()
    else getPermissionState(READING) == PermissionState.GRANTED

  @Command
  fun askForDevicePdfs(invoke: Invoke) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
      if (seesFiles()) invoke.resolve(JSObject()) else requestPermissionForAlias(READING, invoke, "readingAnswered")
      return
    }
    activity.runOnUiThread {
      try {
        try {
          activity.startActivity(Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:${activity.packageName}")))
        } catch (e: ActivityNotFoundException) {
          // Some phones have only the list of all apps
          activity.startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
        }
        invoke.resolve(JSObject())
      } catch (e: Exception) {
        invoke.reject(e.toString())
      }
    }
  }

  /** The interface looks again by itself, whatever the answer was. */
  @PermissionCallback
  fun readingAnswered(invoke: Invoke) = invoke.resolve(JSObject())

  /** Android's own list of files, on the phone and on its memory card. */
  @Command
  fun devicePdfs(invoke: Invoke) = background(invoke) {
    @Suppress("DEPRECATION")
    val root = Environment.getExternalStorageDirectory().path
    val result = JSObject().apply { put("root", root); put("allowed", seesFiles()) }
    if (seesFiles()) {
      @Suppress("DEPRECATION")
      val path = MediaStore.Files.FileColumns.DATA
      val paths = JSArray()
      activity.contentResolver.query(
        MediaStore.Files.getContentUri("external"), arrayOf(path),
        "${MediaStore.Files.FileColumns.MIME_TYPE} = ? OR $path LIKE ?", arrayOf("application/pdf", "%.pdf"), null
      )?.use { while (it.moveToNext()) it.getString(0)?.let(paths::put) }
      result.put("paths", paths)
    }
    result
  }

  private fun mimeType(file: File) =
    MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase()) ?: "application/octet-stream"

  private fun shareable(file: File): Uri =
    FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", file)

  /** Start another app's screen from the main thread. */
  private fun show(invoke: Invoke, intent: () -> Intent) {
    activity.runOnUiThread {
      try {
        activity.startActivity(intent())
        invoke.resolve(JSObject())
      } catch (e: Exception) {
        invoke.reject(e.toString())
      }
    }
  }

  @Command
  fun share(invoke: Invoke) {
    val file = File(invoke.parseArgs(PathArgs::class.java).path)
    show(invoke) {
      val uri = shareable(file)
      val send = Intent(Intent.ACTION_SEND).apply {
        type = mimeType(file)
        putExtra(Intent.EXTRA_STREAM, uri)
        // The share screen reads the file for its preview through this
        clipData = android.content.ClipData.newUri(activity.contentResolver, file.name, uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      Intent.createChooser(send, null)
    }
  }

  /** The system shows its own confirmation, and where to allow installs if needed. */
  @Command
  fun install(invoke: Invoke) {
    val file = File(invoke.parseArgs(PathArgs::class.java).path)
    show(invoke) {
      Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(shareable(file), "application/vnd.android.package-archive")
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
      }
    }
  }

  @Command
  fun print(invoke: Invoke) {
    val args = invoke.parseArgs(PrintArgs::class.java)
    val file = File(args.path)
    activity.runOnUiThread {
      try {
        // What the printer cannot do, the system's screen changes back
        val a4 = PrintAttributes.MediaSize.ISO_A4
        val setup = PrintAttributes.Builder()
          .setMediaSize(if (args.landscape) a4.asLandscape() else a4)
          .setColorMode(if (args.color) PrintAttributes.COLOR_MODE_COLOR else PrintAttributes.COLOR_MODE_MONOCHROME)
          .setDuplexMode(
            if (!args.duplex) PrintAttributes.DUPLEX_MODE_NONE
            else if (args.landscape) PrintAttributes.DUPLEX_MODE_SHORT_EDGE
            else PrintAttributes.DUPLEX_MODE_LONG_EDGE
          )
          .build()
        val manager = activity.getSystemService(Context.PRINT_SERVICE) as PrintManager
        manager.print(file.name, PdfPrintAdapter(file), setup)
        invoke.resolve(JSObject())
      } catch (e: Exception) {
        invoke.reject(e.toString())
      }
    }
  }

  private lateinit var page: WebView

  override fun load(webView: WebView) {
    super.load(webView)
    page = webView
  }

  private val back = object : OnBackPressedCallback(true) {
    override fun handleOnBackPressed() = page.evaluateJavascript("window.dispatchEvent(new Event('systemback'))", null)
  }

  /** While a sheet is open, the back button closes it instead of leaving the screen. */
  @Command
  fun catchBack(invoke: Invoke) {
    val on = invoke.parseArgs(BackArgs::class.java).on
    activity.runOnUiThread {
      back.remove()
      // Added last, it is asked first
      if (on) (activity as ComponentActivity).onBackPressedDispatcher.addCallback(back)
      invoke.resolve(JSObject())
    }
  }

  @Command
  fun haptic(invoke: Invoke) {
    activity.runOnUiThread {
      activity.window.decorView.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
      invoke.resolve(JSObject())
    }
  }

  private fun viewPdf(uri: Uri) = Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/pdf")

  /** The app that opens PDF files; the system itself when it would ask. */
  private fun opensPdf(): String? = activity.packageManager
    .resolveActivity(viewPdf(Uri.parse("content://$SAMPLE/a.pdf")), PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo?.packageName

  @Command
  fun isDefaultApp(invoke: Invoke) =
    invoke.resolve(JSObject().apply { put("mine", opensPdf() == activity.packageName) })

  /**
   * Android has no list of PDF apps to choose from. While none is chosen,
   * opening a file is what asks; when another app was, its own settings are
   * the only place to undo that.
   */
  @Command
  fun chooseDefaultApp(invoke: Invoke) {
    val current = opensPdf()
    val asks = current == null || current == "android" || current.contains("resolver")
    show(invoke) {
      if (!asks) Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$current"))
      else {
        val sample = File(activity.cacheDir, "$SAMPLE.pdf")
        sample.writeBytes(EMPTY_PDF.toByteArray())
        viewPdf(shareable(sample)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
    }
  }

  @Command
  fun setSystemBars(invoke: Invoke) {
    val args = invoke.parseArgs(BarsArgs::class.java)
    activity.runOnUiThread {
      val window = activity.window
      window.decorView.setBackgroundColor(Color.parseColor(args.color))
      WindowCompat.getInsetsController(window, window.decorView).apply {
        isAppearanceLightStatusBars = !args.dark
        isAppearanceLightNavigationBars = !args.dark
      }
      invoke.resolve(JSObject())
    }
  }
}

/** The file is already a PDF, so printing it is copying it. */
private class PdfPrintAdapter(private val file: File) : PrintDocumentAdapter() {
  override fun onLayout(
    old: PrintAttributes?, new: PrintAttributes, cancel: CancellationSignal?, callback: LayoutResultCallback, extras: Bundle?
  ) {
    val info = PrintDocumentInfo.Builder(file.name).setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT).build()
    callback.onLayoutFinished(info, false)
  }

  override fun onWrite(
    pages: Array<out PageRange>?, target: ParcelFileDescriptor, cancel: CancellationSignal?, callback: WriteResultCallback
  ) {
    thread {
      try {
        ParcelFileDescriptor.AutoCloseOutputStream(target).use { to -> file.inputStream().use { it.copyTo(to) } }
        callback.onWriteFinished(arrayOf(PageRange.ALL_PAGES))
      } catch (e: IOException) {
        callback.onWriteFailed(e.message)
      }
    }
  }
}
