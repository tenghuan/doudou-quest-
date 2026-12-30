package com.doudou.parent

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Assert.assertFalse
import org.junit.Test

class ServerConfigTest {

    @Test
    fun normalizesBareIpAndPortToHttp() {
        assertEquals(
            "http://1.2.3.4:8080",
            ServerConfig.normalizeBaseUrl("1.2.3.4:8080"),
        )
        assertEquals(
            "ws://1.2.3.4:8080/ws?role=parent&token=abc",
            ServerConfig.toWebSocketUrl("1.2.3.4:8080", "abc"),
        )
    }

    @Test
    fun normalizesHttpsDomainAndStripsTrailingSlash() {
        assertEquals(
            "https://doudou.example.com",
            ServerConfig.normalizeBaseUrl("https://doudou.example.com/"),
        )
        assertEquals(
            "wss://doudou.example.com/ws?role=parent&token=abc",
            ServerConfig.toWebSocketUrl("https://doudou.example.com/", "abc"),
        )
    }

    @Test
    fun trimsWhitespaceAndLowercasesSchemeAndHost() {
        assertEquals(
            "https://doudou.example.com:8443/app",
            ServerConfig.normalizeBaseUrl("  HTTPS://Doudou.Example.COM:8443/app///  "),
        )
    }

    @Test
    fun encodesSpecialCharactersInWebSocketToken() {
        assertEquals(
            "wss://doudou.example.com/ws?role=parent&token=a%2Bb%2Fc%3D%26d%20e",
            ServerConfig.toWebSocketUrl("https://doudou.example.com", "a+b/c=&d e"),
        )
    }

    @Test
    fun buildsParentWebUrlCleanly() {
        assertEquals(
            "https://doudou.example.com/parent",
            ServerConfig.toParentWebUrl("https://doudou.example.com/"),
        )
        assertEquals(
            "http://1.2.3.4:8080/parent/review",
            ServerConfig.toParentWebUrl("1.2.3.4:8080", "parent/review"),
        )
    }

    @Test
    fun checksSameOriginAccurately() {
        assertTrue(
            ServerConfig.isSameOrigin("http://1.2.3.4:8080/parent/review", "1.2.3.4:8080"),
        )
        assertTrue(
            ServerConfig.isSameOrigin("https://doudou.example.com:443/parent", "https://doudou.example.com/"),
        )
        assertFalse(
            ServerConfig.isSameOrigin("https://evil.example.com/parent", "https://doudou.example.com"),
        )
        assertFalse(
            ServerConfig.isSameOrigin("http://doudou.example.com/parent", "https://doudou.example.com"),
        )
    }

    @Test
    fun rejectsBlankAndInvalidUrls() {
        val invalidInputs = listOf(
            "",
            "   ",
            "ftp://example.com",
            "javascript:alert(1)",
            "ws://1.2.3.4:8080",
            "http://",
            "http:///only-path",
            "//1.2.3.4:8080",
            "http://example.com:99999",
            "http://example.com?a=1",
            "http://example.com#hash",
            "http://bad host:8080",
        )
        for (input in invalidInputs) {
            assertThrows("Expected failure for input: $input", IllegalArgumentException::class.java) {
                ServerConfig.normalizeBaseUrl(input)
            }
        }
    }

    @Test
    fun rejectsBlankToken() {
        assertThrows(IllegalArgumentException::class.java) {
            ServerConfig.toWebSocketUrl("1.2.3.4:8080", "   ")
        }
    }

    @Test
    fun checksAudioCaptureOriginAllowedStrictly() {
        assertTrue(
            ServerConfig.isAudioCaptureOriginAllowed(
                "https://tenghuan724.com.cn",
                "https://tenghuan724.com.cn",
            ),
        )
        assertTrue(
            ServerConfig.isAudioCaptureOriginAllowed(
                "https://tenghuan724.com.cn/",
                "https://tenghuan724.com.cn/parent",
            ),
        )
        assertTrue(
            ServerConfig.isAudioCaptureOriginAllowed(
                "http://1.2.3.4:8080",
                "1.2.3.4:8080",
            ),
        )
        assertFalse(
            ServerConfig.isAudioCaptureOriginAllowed(
                "https://evil.example.com",
                "https://tenghuan724.com.cn",
            ),
        )
        assertFalse(
            ServerConfig.isAudioCaptureOriginAllowed(
                "http://tenghuan724.com.cn",
                "https://tenghuan724.com.cn",
            ),
        )
        assertFalse(
            ServerConfig.isAudioCaptureOriginAllowed(
                null,
                "https://tenghuan724.com.cn",
            ),
        )
        assertFalse(
            ServerConfig.isAudioCaptureOriginAllowed(
                "https://tenghuan724.com.cn",
                null,
            ),
        )
        assertFalse(
            ServerConfig.isAudioCaptureOriginAllowed(
                "   ",
                "https://tenghuan724.com.cn",
            ),
        )
        assertFalse(
            ServerConfig.isAudioCaptureOriginAllowed(
                "https://tenghuan724.com.cn",
                "   ",
            ),
        )
    }

    @Test
    fun checksDownloadUrlAllowedOnlyForSameOriginUploads() {
        assertTrue(
            ServerConfig.isDownloadUrlAllowed(
                "https://tenghuan724.com.cn/uploads/abc-123.docx",
                "https://tenghuan724.com.cn",
            ),
        )
        assertTrue(
            ServerConfig.isDownloadUrlAllowed(
                "http://1.2.3.4:8080/uploads/sheet.pdf",
                "1.2.3.4:8080",
            ),
        )
        assertFalse(
            ServerConfig.isDownloadUrlAllowed(
                "https://evil.example.com/uploads/abc-123.docx",
                "https://tenghuan724.com.cn",
            ),
        )
        assertFalse(
            ServerConfig.isDownloadUrlAllowed(
                "https://tenghuan724.com.cn/parent/tasks",
                "https://tenghuan724.com.cn",
            ),
        )
        assertFalse(
            ServerConfig.isDownloadUrlAllowed(
                "javascript:alert(1)",
                "https://tenghuan724.com.cn",
            ),
        )
        assertFalse(
            ServerConfig.isDownloadUrlAllowed(null, "https://tenghuan724.com.cn"),
        )
    }
}
