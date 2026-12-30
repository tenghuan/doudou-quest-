package com.doudou.parent

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.ImageButton
import android.widget.ProgressBar
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat

class MainActivity : AppCompatActivity() {
    private lateinit var serverConfig: ServerConfig
    private lateinit var webView: WebView
    private lateinit var progressBar: ProgressBar

    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingWebPermissionRequest: PermissionRequest? = null
    private var loadedBaseUrl: String? = null
    private var pendingTargetPath: String? = null

    private val audioPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        val request = pendingWebPermissionRequest
        pendingWebPermissionRequest = null
        if (request == null) return@registerForActivityResult
        if (granted) {
            request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
        } else {
            request.deny()
            Toast.makeText(
                this,
                "需要麦克风权限才能在应用内录制语音哦",
                Toast.LENGTH_LONG,
            ).show()
        }
    }

    private val notificationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (!granted) {
            Toast.makeText(
                this,
                "开启通知权限后，才能及时收到孩子提交与心愿提醒哦",
                Toast.LENGTH_LONG,
            ).show()
        }
    }

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult(),
    ) { result ->
        val callback = filePathCallback
        filePathCallback = null
        if (callback == null) return@registerForActivityResult

        val uris = extractSelectedUris(result.resultCode, result.data)
        callback.onReceiveValue(uris)
    }

    private val settingsLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult(),
    ) { result ->
        val baseUrl = serverConfig.getBaseUrl()
        if (baseUrl.isNullOrBlank()) {
            return@registerForActivityResult
        }
        val urlChanged = result.data?.getBooleanExtra(SettingsActivity.EXTRA_URL_CHANGED, false) == true
        if (result.resultCode == Activity.RESULT_OK) {
            requestNotificationPermissionIfNeeded()
        }
        if (result.resultCode == Activity.RESULT_OK && (urlChanged || loadedBaseUrl != baseUrl)) {
            val targetPath = pendingTargetPath ?: DEFAULT_PARENT_PATH
            pendingTargetPath = null
            loadParentPage(baseUrl, targetPath)
            RealtimeService.startOrReconnect(this)
        } else if (loadedBaseUrl == null) {
            loadParentPage(baseUrl, pendingTargetPath ?: DEFAULT_PARENT_PATH)
            pendingTargetPath = null
            RealtimeService.ensureStarted(this)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        serverConfig = ServerConfig(this)
        NotificationHelper.ensureChannels(this)

        webView = findViewById(R.id.webView)
        progressBar = findViewById(R.id.progressBar)

        findViewById<ImageButton>(R.id.btnSettings).setOnClickListener {
            openSettings()
        }
        findViewById<ImageButton>(R.id.btnRefresh).setOnClickListener {
            val baseUrl = serverConfig.getBaseUrl()
            if (baseUrl.isNullOrBlank()) {
                openSettings()
            } else {
                webView.reload()
            }
        }

        configureWebView()
        registerBackNavigation()

        val initialTarget = sanitizeTargetPath(intent?.getStringExtra(NotificationHelper.EXTRA_TARGET_PATH))
        val baseUrl = serverConfig.getBaseUrl()
        if (baseUrl.isNullOrBlank()) {
            pendingTargetPath = initialTarget
            Toast.makeText(this, "请先填写服务器地址", Toast.LENGTH_SHORT).show()
            openSettings()
        } else {
            requestNotificationPermissionIfNeeded()
            loadParentPage(baseUrl, initialTarget ?: DEFAULT_PARENT_PATH)
            RealtimeService.ensureStarted(this)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val targetPath = sanitizeTargetPath(intent.getStringExtra(NotificationHelper.EXTRA_TARGET_PATH))
            ?: return
        val baseUrl = serverConfig.getBaseUrl()
        if (baseUrl.isNullOrBlank()) {
            pendingTargetPath = targetPath
            openSettings()
            return
        }
        loadParentPage(baseUrl, targetPath)
    }

    override fun onResume() {
        super.onResume()
        if (!serverConfig.getBaseUrl().isNullOrBlank() && !serverConfig.getAuthToken().isNullOrBlank()) {
            RealtimeService.ensureStarted(this)
        }
    }

    override fun onDestroy() {
        pendingWebPermissionRequest?.deny()
        pendingWebPermissionRequest = null
        filePathCallback?.onReceiveValue(null)
        filePathCallback = null
        webView.stopLoading()
        webView.removeJavascriptInterface(JS_BRIDGE_NAME)
        webView.destroy()
        super.onDestroy()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = false
            allowContentAccess = true
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            cacheMode = WebSettings.LOAD_DEFAULT
            useWideViewPort = true
            loadWithOverviewMode = true
        }

        webView.addJavascriptInterface(ParentJsBridge(applicationContext), JS_BRIDGE_NAME)

        webView.setDownloadListener { url, _, _, _, _ ->
            if (ServerConfig.isDownloadUrlAllowed(url, serverConfig.getBaseUrl())) {
                openExternalUri(Uri.parse(url))
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?,
            ): Boolean {
                val uri = request?.url ?: return false
                val urlString = uri.toString()
                if (urlString == "about:blank") return false
                val baseUrl = serverConfig.getBaseUrl() ?: return false
                val scheme = uri.scheme?.lowercase()
                if ((scheme == "http" || scheme == "https") && ServerConfig.isSameOrigin(urlString, baseUrl)) {
                    return false
                }
                openExternalUri(uri)
                return true
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                if (newProgress in 1..99) {
                    progressBar.visibility = View.VISIBLE
                    progressBar.progress = newProgress
                } else {
                    progressBar.visibility = View.GONE
                }
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                if (request == null) return
                val resources = request.resources ?: emptyArray()
                val wantsAudio = resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)
                val allowedOrigin = ServerConfig.isAudioCaptureOriginAllowed(
                    request.origin?.toString(),
                    serverConfig.getBaseUrl(),
                )
                if (!wantsAudio || !allowedOrigin) {
                    request.deny()
                    return
                }
                val granted = ContextCompat.checkSelfPermission(
                    this@MainActivity,
                    Manifest.permission.RECORD_AUDIO,
                ) == PackageManager.PERMISSION_GRANTED
                if (granted) {
                    request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                } else {
                    pendingWebPermissionRequest?.deny()
                    pendingWebPermissionRequest = request
                    audioPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
                }
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?,
            ): Boolean {
                this@MainActivity.filePathCallback?.onReceiveValue(null)
                this@MainActivity.filePathCallback = filePathCallback

                val chooserIntent = try {
                    fileChooserParams?.createIntent()?.apply {
                        if (fileChooserParams.mode == FileChooserParams.MODE_OPEN_MULTIPLE) {
                            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                        }
                    }
                } catch (_: RuntimeException) {
                    null
                } ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "*/*"
                    putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                }

                return try {
                    fileChooserLauncher.launch(chooserIntent)
                    true
                } catch (_: ActivityNotFoundException) {
                    this@MainActivity.filePathCallback?.onReceiveValue(null)
                    this@MainActivity.filePathCallback = null
                    Toast.makeText(this@MainActivity, "未找到可用的文件选择器", Toast.LENGTH_SHORT).show()
                    false
                }
            }
        }
    }

    private fun registerBackNavigation() {
        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    if (webView.canGoBack()) {
                        webView.goBack()
                    } else {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                    }
                }
            },
        )
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }

    private fun loadParentPage(baseUrl: String, targetPath: String) {
        loadedBaseUrl = baseUrl
        val url = ServerConfig.toParentWebUrl(baseUrl, targetPath)
        webView.loadUrl(url)
    }

    private fun openSettings() {
        settingsLauncher.launch(Intent(this, SettingsActivity::class.java))
    }

    private fun openExternalUri(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, "无法打开外部链接", Toast.LENGTH_SHORT).show()
        }
    }

    private fun extractSelectedUris(resultCode: Int, data: Intent?): Array<Uri>? {
        if (resultCode != Activity.RESULT_OK || data == null) {
            return null
        }
        val clipData = data.clipData
        if (clipData != null && clipData.itemCount > 0) {
            val list = mutableListOf<Uri>()
            for (i in 0 until clipData.itemCount) {
                clipData.getItemAt(i)?.uri?.let { list.add(it) }
            }
            return if (list.isEmpty()) null else list.toTypedArray()
        }
        val singleUri = data.data
        return if (singleUri != null) arrayOf(singleUri) else null
    }

    private fun sanitizeTargetPath(rawPath: String?): String? {
        val trimmed = rawPath?.trim() ?: return null
        return if (trimmed.startsWith("/parent")) trimmed else null
    }

    companion object {
        private const val JS_BRIDGE_NAME = "AndroidParentBridge"
        private const val DEFAULT_PARENT_PATH = "/parent"
    }
}
