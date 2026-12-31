package com.doudou.parent

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

object NotificationHelper {
    const val CHANNEL_KEEPALIVE = "service_keepalive"
    const val CHANNEL_ALERTS = "parent_alerts"
    const val KEEPALIVE_NOTIFICATION_ID = 1001
    const val EXTRA_TARGET_PATH = "extra_target_path"

    private val ALERT_VIBRATION_PATTERN = longArrayOf(0L, 220L, 120L, 220L)

    data class AlertPayload(
        val notificationId: Int,
        val title: String,
        val body: String,
        val targetPath: String,
    )

    fun ensureChannels(context: Context) {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

        val keepAliveChannel = NotificationChannel(
            CHANNEL_KEEPALIVE,
            "实时提醒保持连接",
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = "保持家长端与服务器连接，确保及时收到孩子的状态提醒"
            setShowBadge(false)
            enableVibration(false)
            setSound(null, null)
        }

        val soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
        val audioAttributes = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()

        val alertChannel = NotificationChannel(
            CHANNEL_ALERTS,
            "孩子动态提醒",
            NotificationManager.IMPORTANCE_HIGH,
        ).apply {
            description = "任务提交验收、超时提醒、专注中断与新心愿通知"
            enableVibration(true)
            vibrationPattern = ALERT_VIBRATION_PATTERN
            enableLights(true)
            setShowBadge(true)
            setSound(soundUri, audioAttributes)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        }

        manager.createNotificationChannel(keepAliveChannel)
        manager.createNotificationChannel(alertChannel)
    }

    fun buildKeepAliveNotification(context: Context, statusText: String): Notification {
        ensureChannels(context)
        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val contentIntent = PendingIntent.getActivity(
            context,
            KEEPALIVE_NOTIFICATION_ID,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        return NotificationCompat.Builder(context, CHANNEL_KEEPALIVE)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(context.getString(R.string.app_name))
            .setContentText(statusText)
            .setOngoing(true)
            .setSilent(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setContentIntent(contentIntent)
            .build()
    }

    fun updateKeepAliveNotification(context: Context, statusText: String) {
        if (!canPostNotifications(context)) {
            return
        }
        try {
            NotificationManagerCompat.from(context)
                .notify(KEEPALIVE_NOTIFICATION_ID, buildKeepAliveNotification(context, statusText))
        } catch (_: SecurityException) {
            // Permission revoked concurrently; ignore cleanly.
        }
    }

    fun mapRealtimeEvent(
        eventType: String,
        rawMessage: String?,
        taskId: String?,
        wishId: String?,
    ): AlertPayload? {
        val message = rawMessage?.trim()?.takeIf { it.isNotEmpty() }
        val template = when (eventType) {
            "task_submitted" -> Triple(
                "孩子提交了任务 ✨",
                message ?: "快打开「待验收」看看并给孩子点个赞吧",
                "/parent/review",
            )
            "task_overdue" -> Triple(
                "任务到时间未开动",
                message ?: "可以发一条温和提醒或帮忙顺延时间",
                "/parent",
            )
            "task_buffer_started" -> Triple(
                "孩子开启了 3 分钟缓冲",
                message ?: "正在收尾准备开始任务",
                "/parent",
            )
            "focus_interrupted" -> Triple(
                "孩子暂时离开了专注页",
                message ?: "留意一下专注状态，必要时轻轻提醒",
                "/parent",
            )
            "wish_created" -> Triple(
                "收到新的小心愿 🌟",
                message ?: "孩子许下了新心愿，去看看并设定积分吧",
                "/parent/wishes",
            )
            "wish_redeem_requested" -> Triple(
                "收到心愿兑现申请 🎁",
                message ?: "孩子攒够积分啦，快来安排兑现吧",
                "/parent/wishes",
            )
            else -> return null
        }

        val eventKey = listOf(eventType, taskId ?: "", wishId ?: "").joinToString(":")
        val notificationId = (eventKey.hashCode() and 0x7FFFFFFF) % 100_000 + 2_000
        return AlertPayload(
            notificationId = notificationId,
            title = template.first,
            body = template.second,
            targetPath = template.third,
        )
    }

    fun showRealtimeEventAlert(
        context: Context,
        eventType: String,
        rawMessage: String?,
        taskId: String?,
        wishId: String?,
    ) {
        val payload = mapRealtimeEvent(eventType, rawMessage, taskId, wishId) ?: return
        if (!canPostNotifications(context)) {
            return
        }
        ensureChannels(context)

        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(EXTRA_TARGET_PATH, payload.targetPath)
        }
        val contentIntent = PendingIntent.getActivity(
            context,
            payload.notificationId,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val notification = NotificationCompat.Builder(context, CHANNEL_ALERTS)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(payload.title)
            .setContentText(payload.body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(payload.body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setVibrate(ALERT_VIBRATION_PATTERN)
            .setAutoCancel(true)
            .setContentIntent(contentIntent)
            .build()

        try {
            NotificationManagerCompat.from(context).notify(payload.notificationId, notification)
        } catch (_: SecurityException) {
            // Permission revoked concurrently; ignore cleanly.
        }
    }

    private fun canPostNotifications(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }
}
