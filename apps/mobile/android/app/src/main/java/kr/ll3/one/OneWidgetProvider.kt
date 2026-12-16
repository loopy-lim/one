package kr.ll3.one

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.widget.RemoteViews
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import com.facebook.react.BaseReactPackage
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.text.NumberFormat
import java.util.concurrent.TimeUnit
import org.json.JSONObject

private const val WORK = "one.widget.refresh"
private fun Context.cards() = getSharedPreferences("one.widget", Context.MODE_PRIVATE)
private fun Context.provider() = ComponentName(this, OneWidgetProvider::class.java)

class OneWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = render(context)

  override fun onDisabled(context: Context) {
    WorkManager.getInstance(context).cancelUniqueWork(WORK)
    context.cards().edit().clear().apply()
  }

  companion object {
    fun render(context: Context) {
      val manager = AppWidgetManager.getInstance(context)
      val ids = manager.getAppWidgetIds(context.provider())
      if (ids.isEmpty()) return
      val views = RemoteViews(context.packageName, R.layout.one_widget)
      val launch = PendingIntent.getActivity(context, 0, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
      views.setOnClickPendingIntent(R.id.widget_root, launch)
      val json = context.cards().getString("card", null)
      val work = WorkManager.getInstance(context)
      if (json.isNullOrEmpty()) {
        views.setTextViewText(R.id.widget_title, "One")
        views.setTextViewText(R.id.widget_value, "One에서 위젯 선택")
        views.setTextViewText(R.id.widget_info, "")
        views.setImageViewBitmap(R.id.widget_chart, null)
        work.cancelUniqueWork(WORK)
      } else {
        val card = JSONObject(json)
        val format = NumberFormat.getNumberInstance().apply { maximumFractionDigits = 2 }
        val value = format.format(card.getDouble("value"))
        val goal = if (card.getString("kind") == "ProgressRing") " / ${format.format(card.getDouble("goal"))}" else ""
        views.setTextViewText(R.id.widget_title, card.getString("title"))
        views.setTextViewText(R.id.widget_value, "$value$goal ${card.getString("unit")}")
        views.setTextViewText(R.id.widget_info, card.optString("period"))
        views.setImageViewBitmap(R.id.widget_chart, chart(card))
        val request = PeriodicWorkRequestBuilder<WidgetWorker>(2, TimeUnit.HOURS)
          .setInitialDelay(2, TimeUnit.HOURS).build()
        work.enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.KEEP, request)
      }
      manager.updateAppWidget(ids, views)
    }

    private fun chart(card: JSONObject): Bitmap {
      val bitmap = Bitmap.createBitmap(336, 96, Bitmap.Config.ARGB_8888)
      val canvas = Canvas(bitmap)
      val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.rgb(128, 168, 255) }
      val series = card.getJSONArray("points")
      val values = List(series.length()) { series.getDouble(it) }
      when (card.getString("kind")) {
        "ProgressRing" -> {
          val fraction = if (card.getDouble("goal") > 0) card.getDouble("value") / card.getDouble("goal") else 0.0
          paint.style = Paint.Style.STROKE
          paint.strokeWidth = 12f
          paint.alpha = 50
          canvas.drawCircle(168f, 48f, 40f, paint)
          paint.alpha = 255
          paint.strokeCap = Paint.Cap.ROUND
          canvas.drawArc(128f, 8f, 208f, 88f, -90f, 360f * fraction.coerceIn(0.0, 1.0).toFloat(), false, paint)
        }
        "ActivityHeatmap" -> values.forEachIndexed { index, level ->
          val x = (index % 14) * 24f
          val y = (index / 14) * 24f + 24f
          paint.alpha = 40 + level.toInt().coerceIn(0, 4) * 53
          canvas.drawRoundRect(x, y, x + 20, y + 20, 4f, 4f, paint)
        }
        else -> {
          val peak = maxOf(1.0, values.maxOrNull() ?: 0.0)
          val step = 336f / maxOf(1, values.size)
          values.forEachIndexed { index, point ->
            val height = maxOf(3f, (point / peak * 96).toFloat())
            canvas.drawRoundRect(index * step, 96f - height, (index + 1) * step - 3f, 96f, 3f, 3f, paint)
          }
        }
      }
      return bitmap
    }
  }
}

class OneWidgetModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "OneWidget"

  @ReactMethod fun finish(runId: String, success: Boolean) = WidgetWorker.finish(runId, success)

  @ReactMethod fun selected(promise: Promise) = promise.resolve(context.cards().getString("id", ""))

  @ReactMethod fun publish(id: String, card: String, promise: Promise) {
    if (context.cards().getString("id", "") == id) save(id, card)
    promise.resolve(null)
  }

  private fun save(id: String, card: String) {
    val editor = context.cards().edit()
    if (card.isEmpty()) editor.clear() else editor.putString("id", id).putString("card", card)
    editor.apply()
    OneWidgetProvider.render(context)
  }

  @ReactMethod fun select(id: String, card: String, promise: Promise) {
    save(id, card)
    val manager = AppWidgetManager.getInstance(context)
    if (id.isEmpty()) return promise.resolve("홈 화면 표시를 중지했습니다.")
    if (manager.getAppWidgetIds(context.provider()).isNotEmpty()) return promise.resolve("홈 화면 위젯을 변경했습니다.")
    context.runOnUiQueueThread {
      val requested = runCatching {
        manager.isRequestPinAppWidgetSupported && manager.requestPinAppWidget(context.provider(), null, null)
      }.getOrDefault(false)
      promise.resolve(if (requested) "홈 화면 추가를 확인하세요." else "홈 화면을 길게 눌러 위젯에서 One을 추가하세요.")
    }
  }
}

class OneWidgetPackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext) =
    if (name == "OneWidget") OneWidgetModule(reactContext) else null

  override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
    mapOf("OneWidget" to ReactModuleInfo("OneWidget", "OneWidget", false, false, false, false))
  }
}
