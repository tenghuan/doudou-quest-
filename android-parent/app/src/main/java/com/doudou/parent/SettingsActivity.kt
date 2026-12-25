package com.doudou.parent

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.ImageButton
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity

class SettingsActivity : AppCompatActivity() {
    private lateinit var serverConfig: ServerConfig
    private lateinit var etServerUrl: EditText
    private lateinit var tvUrlError: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_settings)

        serverConfig = ServerConfig(this)
        etServerUrl = findViewById(R.id.etServerUrl)
        tvUrlError = findViewById(R.id.tvUrlError)

        etServerUrl.setText(serverConfig.getBaseUrl().orEmpty())

        findViewById<ImageButton>(R.id.btnBack).setOnClickListener {
            finish()
        }
        findViewById<Button>(R.id.btnSaveServer).setOnClickListener {
            saveServerUrl()
        }
        findViewById<Button>(R.id.btnBatteryOpt).setOnClickListener {
            openBatteryOptimizationSettings()
        }
        findViewById<Button>(R.id.btnAutostart).setOnClickListener {
            openXiaomiAutostartSettings()
        }
    }

    private fun saveServerUrl() {
        val raw = etServerUrl.text?.toString().orEmpty()
        val previousUrl = serverConfig.getBaseUrl()
        val normalized = try {
            serverConfig.setBaseUrl(raw)
        } catch (e: IllegalArgumentException) {
            tvUrlError.text = e.message ?: "服务器地址格式不正确"
            tvUrlError.visibility = View.VISIBLE
            return
        }

        tvUrlError.visibility = View.GONE
        etServerUrl.setText(normalized)

        val urlChanged = previousUrl != normalized
        if (!serverConfig.getAuthToken().isNullOrBlank()) {
            RealtimeService.startOrReconnect(this)
        }

        Toast.makeText(this, "已保存服务器地址：$normalized", Toast.LENGTH_SHORT).show()
        val data = Intent().putExtra(EXTRA_URL_CHANGED, urlChanged)
        setResult(Activity.RESULT_OK, data)
        finish()
    }

    private fun openBatteryOptimizationSettings() {
        val powerManager = getSystemService(POWER_SERVICE) as PowerManager
        if (powerManager.isIgnoringBatteryOptimizations(packageName)) {
            Toast.makeText(this, "当前已关闭省电限制，正在保护后台提醒", Toast.LENGTH_SHORT).show()
            return
        }

        val requestIntent = Intent(
            Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
            Uri.parse("package:$packageName"),
        )
        if (tryStartActivity(requestIntent)) {
            return
        }

        val listIntent = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
        if (tryStartActivity(listIntent)) {
            Toast.makeText(this, "请在列表中找到「拼豆计划 · 家长端」并设为不优化", Toast.LENGTH_LONG).show()
            return
        }

        openAppDetailsFallback("请进入「省电策略」选择「无限制」")
    }

    private fun openXiaomiAutostartSettings() {
        val miuiComponentIntent = Intent().apply {
            component = ComponentName(
                "com.miui.securitycenter",
                "com.miui.permcenter.autostart.AutoStartManagementActivity",
            )
        }
        if (tryStartActivity(miuiComponentIntent)) {
            Toast.makeText(this, "请开启「拼豆计划 · 家长端」的自启动权限", Toast.LENGTH_LONG).show()
            return
        }

        val miuiActionIntent = Intent("miui.intent.action.OP_AUTO_START").apply {
            addCategory(Intent.CATEGORY_DEFAULT)
        }
        if (tryStartActivity(miuiActionIntent)) {
            Toast.makeText(this, "请开启「拼豆计划 · 家长端」的自启动权限", Toast.LENGTH_LONG).show()
            return
        }

        openAppDetailsFallback("请在应用详情中开启「自启动」并关闭省电限制")
    }

    private fun openAppDetailsFallback(tip: String) {
        val detailsIntent = Intent(
            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.parse("package:$packageName"),
        )
        if (tryStartActivity(detailsIntent)) {
            Toast.makeText(this, tip, Toast.LENGTH_LONG).show()
        } else {
            Toast.makeText(this, "未能自动跳转，请手动在系统设置中调整", Toast.LENGTH_LONG).show()
        }
    }

    private fun tryStartActivity(intent: Intent): Boolean {
        return try {
            startActivity(intent)
            true
        } catch (_: ActivityNotFoundException) {
            false
        } catch (_: SecurityException) {
            false
        }
    }

    companion object {
        const val EXTRA_URL_CHANGED = "extra_url_changed"
    }
}
