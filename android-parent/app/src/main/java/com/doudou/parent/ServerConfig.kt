package com.doudou.parent

import android.content.Context
import android.content.SharedPreferences
import java.net.URI
import java.net.URISyntaxException
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.Locale

class ServerConfig(context: Context) {
    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun getBaseUrl(): String? {
        val raw = prefs.getString(KEY_BASE_URL, null) ?: return null
        return try {
            normalizeBaseUrl(raw)
        } catch (_: IllegalArgumentException) {
            null
        }
    }

    fun setBaseUrl(raw: String): String {
        val normalized = normalizeBaseUrl(raw)
        prefs.edit().putString(KEY_BASE_URL, normalized).apply()
        return normalized
    }

    fun clearBaseUrl() {
        prefs.edit().remove(KEY_BASE_URL).apply()
    }

    fun getAuthToken(): String? {
        val token = prefs.getString(KEY_AUTH_TOKEN, null)?.trim()
        return if (token.isNullOrEmpty()) null else token
    }

    fun setAuthToken(token: String) {
        val trimmed = token.trim()
        if (trimmed.isEmpty()) {
            throw IllegalArgumentException("登录凭证不能为空")
        }
        prefs.edit().putString(KEY_AUTH_TOKEN, trimmed).apply()
    }

    fun clearAuthToken() {
        prefs.edit().remove(KEY_AUTH_TOKEN).apply()
    }

    companion object {
        private const val PREFS_NAME = "doudou_parent_prefs"
        private const val KEY_BASE_URL = "server_base_url"
        private const val KEY_AUTH_TOKEN = "parent_auth_token"

        // Matches explicit schemes without "//" (e.g. javascript:alert(1), ftp:host)
        // while allowing host:port inputs such as "1.2.3.4:8080" or "localhost:3000".
        private val NON_HTTP_SCHEME_REGEX = Regex("^[a-zA-Z][a-zA-Z0-9+.-]*:(?!\\d+(?:/|$))")

        fun normalizeBaseUrl(raw: String): String {
            val trimmed = raw.trim()
            if (trimmed.isEmpty()) {
                throw IllegalArgumentException("服务器地址不能为空")
            }
            if (trimmed.any { it.isWhitespace() }) {
                throw IllegalArgumentException("服务器地址不能包含空格")
            }
            if (trimmed.startsWith("//")) {
                throw IllegalArgumentException("服务器地址格式不正确")
            }

            val withScheme = when {
                trimmed.contains("://") -> trimmed
                NON_HTTP_SCHEME_REGEX.containsMatchIn(trimmed) ->
                    throw IllegalArgumentException("仅支持 http:// 或 https:// 地址")
                else -> "http://$trimmed"
            }

            val uri = try {
                URI(withScheme)
            } catch (e: URISyntaxException) {
                throw IllegalArgumentException("服务器地址格式不正确: ${e.message}", e)
            }

            val scheme = uri.scheme?.lowercase(Locale.ROOT)
                ?: throw IllegalArgumentException("缺少协议头（http:// 或 https://）")
            if (scheme != "http" && scheme != "https") {
                throw IllegalArgumentException("仅支持 http:// 或 https:// 地址")
            }

            val host = uri.host?.lowercase(Locale.ROOT)
            if (host.isNullOrBlank()) {
                throw IllegalArgumentException("服务器域名或 IP 不能为空")
            }

            val port = uri.port
            if (port != -1 && (port < 1 || port > 65535)) {
                throw IllegalArgumentException("端口号必须在 1 到 65535 之间")
            }

            if (uri.rawQuery != null || uri.rawFragment != null) {
                throw IllegalArgumentException("服务器地址不要包含查询参数或锚点")
            }

            val cleanPath = (uri.rawPath ?: "").trimEnd('/')
            val portPart = if (port != -1) ":$port" else ""
            return "$scheme://$host$portPart$cleanPath"
        }

        fun toWebSocketUrl(baseUrl: String, token: String): String {
            val normalized = normalizeBaseUrl(baseUrl)
            val trimmedToken = token.trim()
            if (trimmedToken.isEmpty()) {
                throw IllegalArgumentException("登录凭证不能为空")
            }
            val wsBase = when {
                normalized.startsWith("https://") -> "wss://" + normalized.removePrefix("https://")
                normalized.startsWith("http://") -> "ws://" + normalized.removePrefix("http://")
                else -> throw IllegalArgumentException("仅支持 http:// 或 https:// 地址")
            }
            val encodedToken = URLEncoder.encode(trimmedToken, StandardCharsets.UTF_8.name())
                .replace("+", "%20")
            return "$wsBase/ws?role=parent&token=$encodedToken"
        }

        fun toParentWebUrl(baseUrl: String, path: String = "/parent"): String {
            val normalized = normalizeBaseUrl(baseUrl)
            val safePath = if (path.startsWith("/")) path else "/$path"
            return "$normalized$safePath"
        }

        fun isSameOrigin(url: String, baseUrl: String): Boolean {
            return try {
                val target = URI(url)
                val base = URI(normalizeBaseUrl(baseUrl))
                val targetScheme = target.scheme?.lowercase(Locale.ROOT) ?: return false
                val baseScheme = base.scheme?.lowercase(Locale.ROOT) ?: return false
                if (targetScheme != baseScheme) return false
                val targetHost = target.host?.lowercase(Locale.ROOT) ?: return false
                val baseHost = base.host?.lowercase(Locale.ROOT) ?: return false
                if (targetHost != baseHost) return false
                effectivePort(targetScheme, target.port) == effectivePort(baseScheme, base.port)
            } catch (_: IllegalArgumentException) {
                false
            } catch (_: URISyntaxException) {
                false
            }
        }

        fun isAudioCaptureOriginAllowed(originUrl: String?, configuredBaseUrl: String?): Boolean {
            val origin = originUrl?.trim()
            val base = configuredBaseUrl?.trim()
            if (origin.isNullOrEmpty() || base.isNullOrEmpty()) {
                return false
            }
            return isSameOrigin(origin, base)
        }

        fun isDownloadUrlAllowed(url: String?, configuredBaseUrl: String?): Boolean {
            val target = url?.trim()
            val base = configuredBaseUrl?.trim()
            if (target.isNullOrEmpty() || base.isNullOrEmpty()) {
                return false
            }
            if (!isSameOrigin(target, base)) {
                return false
            }
            return try {
                val path = URI(target).rawPath ?: return false
                path.startsWith("/uploads/")
            } catch (_: URISyntaxException) {
                false
            }
        }

        private fun effectivePort(scheme: String, port: Int): Int {
            if (port != -1) return port
            return if (scheme == "https") 443 else 80
        }
    }
}
