package com.doudou.parent

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONException
import org.json.JSONObject
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

class RealtimeService : Service() {
    private val mainHandler = Handler(Looper.getMainLooper())
    private val generationCounter = AtomicInteger(0)

    private lateinit var serverConfig: ServerConfig
    private lateinit var okHttpClient: OkHttpClient

    private var activeWebSocket: WebSocket? = null
    private var activeWsUrl: String? = null
    private var isConnectedOrConnecting: Boolean = false
    private var isStopping: Boolean = false
    private var reconnectDelayMs: Long = INITIAL_RECONNECT_DELAY_MS
    private var currentStatusText: String = STATUS_CONNECTING

    private val reconnectRunnable = Runnable {
        if (!isStopping) {
            connect(forceReconnect = true, resetBackoff = false)
        }
    }

    override fun onCreate() {
        super.onCreate()
        serverConfig = ServerConfig(applicationContext)
        NotificationHelper.ensureChannels(applicationContext)
        okHttpClient = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(0, TimeUnit.MILLISECONDS)
            .pingInterval(30, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .build()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action ?: ACTION_START
        if (action == ACTION_STOP) {
            isStopping = true
            disconnectCurrentSocket()
            stopForegroundCompat()
            stopSelf()
            return START_NOT_STICKY
        }

        // Always enter foreground before any early stopSelf to satisfy Android 8+ rules.
        // Preserve currentStatusText on ACTION_START so onResume doesn't overwrite "已连接".
        isStopping = false
        when (action) {
            ACTION_RECONNECT -> {
                enterForeground(STATUS_CONNECTING)
                connect(forceReconnect = true, resetBackoff = true)
            }
            else -> {
                enterForeground(currentStatusText)
                connect(forceReconnect = false, resetBackoff = false)
            }
        }

        return START_STICKY
    }

    override fun onDestroy() {
        isStopping = true
        disconnectCurrentSocket()
        okHttpClient.dispatcher.cancelAll()
        okHttpClient.connectionPool.evictAll()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun enterForeground(statusText: String) {
        currentStatusText = statusText
        val notification = NotificationHelper.buildKeepAliveNotification(applicationContext, statusText)
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
        } else {
            0
        }
        ServiceCompat.startForeground(
            this,
            NotificationHelper.KEEPALIVE_NOTIFICATION_ID,
            notification,
            type,
        )
    }

    private fun updateStatus(statusText: String) {
        currentStatusText = statusText
        NotificationHelper.updateKeepAliveNotification(applicationContext, statusText)
    }

    private fun stopForegroundCompat() {
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    }

    private fun connect(forceReconnect: Boolean, resetBackoff: Boolean = false) {
        val baseUrl = serverConfig.getBaseUrl()
        val token = serverConfig.getAuthToken()
        if (baseUrl.isNullOrBlank() || token.isNullOrBlank()) {
            disconnectCurrentSocket()
            stopForegroundCompat()
            stopSelf()
            return
        }

        val wsUrl = try {
            ServerConfig.toWebSocketUrl(baseUrl, token)
        } catch (_: IllegalArgumentException) {
            updateStatus("服务器地址格式有误，请在设置中检查")
            return
        }

        if (!forceReconnect && isConnectedOrConnecting && activeWsUrl == wsUrl) {
            return
        }

        mainHandler.removeCallbacks(reconnectRunnable)
        disconnectCurrentSocket()
        if (resetBackoff) {
            reconnectDelayMs = INITIAL_RECONNECT_DELAY_MS
        }

        val generation = generationCounter.incrementAndGet()
        activeWsUrl = wsUrl
        isConnectedOrConnecting = true
        updateStatus(STATUS_CONNECTING)

        val request = Request.Builder().url(wsUrl).build()
        activeWebSocket = okHttpClient.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                mainHandler.post {
                    if (isStopping || generation != generationCounter.get()) return@post
                    reconnectDelayMs = INITIAL_RECONNECT_DELAY_MS
                    isConnectedOrConnecting = true
                    updateStatus("已连接，正在守护孩子动态")
                }
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                if (isStopping || generation != generationCounter.get()) return
                handleIncomingJson(text)
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(code, reason)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                mainHandler.post {
                    if (isStopping || generation != generationCounter.get()) return@post
                    isConnectedOrConnecting = false
                    activeWebSocket = null
                    scheduleReconnect("连接已断开，正在重连…")
                }
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                val statusCode = response?.code
                mainHandler.post {
                    if (isStopping || generation != generationCounter.get()) return@post
                    isConnectedOrConnecting = false
                    activeWebSocket = null
                    if (statusCode == 401) {
                        updateStatus("登录已失效，请打开家长端重新输入口令")
                        return@post
                    }
                    scheduleReconnect("连接波动，将在 ${reconnectDelayMs / 1000} 秒后重连…")
                }
            }
        })
    }

    private fun handleIncomingJson(text: String) {
        val json = try {
            JSONObject(text)
        } catch (_: JSONException) {
            return
        }
        val eventType = optNonBlankString(json, "type") ?: return
        val message = optNonBlankString(json, "message")
        val taskId = optNonBlankString(json, "taskId")
        val wishId = optNonBlankString(json, "wishId")

        NotificationHelper.showRealtimeEventAlert(
            context = applicationContext,
            eventType = eventType,
            rawMessage = message,
            taskId = taskId,
            wishId = wishId,
        )
    }

    private fun optNonBlankString(json: JSONObject, key: String): String? {
        if (!json.has(key) || json.isNull(key)) {
            return null
        }
        val value = json.optString(key, "").trim()
        return if (value.isEmpty()) null else value
    }

    private fun scheduleReconnect(statusText: String) {
        if (isStopping) return
        updateStatus(statusText)
        val delay = reconnectDelayMs
        reconnectDelayMs = (reconnectDelayMs * 2).coerceAtMost(MAX_RECONNECT_DELAY_MS)
        mainHandler.removeCallbacks(reconnectRunnable)
        mainHandler.postDelayed(reconnectRunnable, delay)
    }

    private fun disconnectCurrentSocket() {
        generationCounter.incrementAndGet()
        mainHandler.removeCallbacks(reconnectRunnable)
        isConnectedOrConnecting = false
        activeWsUrl = null
        val ws = activeWebSocket
        activeWebSocket = null
        ws?.close(1000, "reconnect_or_stop")
    }

    companion object {
        const val ACTION_START = "com.doudou.parent.action.START"
        const val ACTION_RECONNECT = "com.doudou.parent.action.RECONNECT"
        const val ACTION_STOP = "com.doudou.parent.action.STOP"

        private const val INITIAL_RECONNECT_DELAY_MS = 3_000L
        private const val MAX_RECONNECT_DELAY_MS = 30_000L
        private const val STATUS_CONNECTING = "实时提醒连接中…"

        fun ensureStarted(context: Context) {
            dispatch(context, ACTION_START)
        }

        fun startOrReconnect(context: Context) {
            dispatch(context, ACTION_RECONNECT)
        }

        fun stop(context: Context) {
            try {
                context.applicationContext.stopService(
                    Intent(context.applicationContext, RealtimeService::class.java),
                )
            } catch (_: RuntimeException) {
                // Ignore if service cannot be reached during teardown.
            }
        }

        private fun dispatch(context: Context, action: String) {
            val appContext = context.applicationContext
            val config = ServerConfig(appContext)
            if (config.getBaseUrl().isNullOrBlank() || config.getAuthToken().isNullOrBlank()) {
                stop(appContext)
                return
            }
            val intent = Intent(appContext, RealtimeService::class.java).apply {
                this.action = action
            }
            try {
                ContextCompat.startForegroundService(appContext, intent)
            } catch (_: RuntimeException) {
                // Android 12+ may restrict starting FGS from background states;
                // service will resume automatically on next foreground open.
            }
        }
    }
}
