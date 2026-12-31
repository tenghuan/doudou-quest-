package com.doudou.parent

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface

class ParentJsBridge(context: Context) {
    private val appContext = context.applicationContext
    private val serverConfig = ServerConfig(appContext)
    private val mainHandler = Handler(Looper.getMainLooper())

    @JavascriptInterface
    fun onAuthToken(token: String?) {
        val trimmed = token?.trim().orEmpty()
        if (trimmed.isEmpty()) {
            return
        }
        serverConfig.setAuthToken(trimmed)
        mainHandler.post {
            RealtimeService.startOrReconnect(appContext)
        }
    }

    @JavascriptInterface
    fun onLogout() {
        serverConfig.clearAuthToken()
        mainHandler.post {
            RealtimeService.stop(appContext)
        }
    }
}
