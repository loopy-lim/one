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
import android.graphics.RectF
import android.view.View
import android.net.Uri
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
private const val PINNED = "kr.ll3.one.WIDGET_PINNED"
private fun Context.cards() = getSharedPreferences("one.widget", Context.MODE_PRIVATE)
private fun Context.provider() = ComponentName(this, OneWidgetProvider::class.java)

class OneWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = render(context)

  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != PINNED) return super.onReceive(context, intent)
    val slot = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
    val id = intent.getStringExtra("id") ?: return
    val card = intent.getStringExtra("card") ?: return
    val slots = bindings(context)
    if (slot in slots && slots[slot] == null) bind(context, slot, id, card)
  }

  override fun onDeleted(context: Context, ids: IntArray) {
    val prefs = context.cards()
    val edit = prefs.edit()
    val remaining = bindings(context).filterKeys { it !in ids }.values
    for (slot in ids) {
      val id = prefs.getString("slot.$slot", null)
      edit.remove("slot.$slot")
      if (id != null && id !in remaining) edit.remove("card.$id")
    }
    edit.apply()
    render(context)
  }

  override fun onDisabled(context: Context) {
    WorkManager.getInstance(context).cancelUniqueWork(WORK)
    context.cards().edit().clear().apply()
  }

  companion object {
    fun bindings(context: Context): Map<Int, String?> {
      val prefs = context.cards()
      val slots = AppWidgetManager.getInstance(context).getAppWidgetIds(context.provider())
      val legacy = prefs.getString("id", null)
      if (legacy != null && slots.isNotEmpty()) {
        val edit = prefs.edit().remove("id").remove("card")
        edit.putString("card.$legacy", prefs.getString("card", null))
        for (slot in slots) edit.putString("slot.$slot", legacy)
        edit.apply()
      }
      return slots.associateWith { prefs.getString("slot.$it", null) }
    }

    fun bind(context: Context, slot: Int, id: String, card: String) {
      context.cards().edit().putString("slot.$slot", id).putString("card.$id", card).apply()
      render(context, setOf(slot))
    }

    fun publish(context: Context, id: String, card: String) {
      val slots = bindings(context).filterValues { it == id }.keys
      if (slots.isEmpty()) return
      val edit = context.cards().edit()
      if (card.isEmpty()) {
        slots.forEach { edit.remove("slot.$it") }
        edit.remove("card.$id")
      } else edit.putString("card.$id", card)
      edit.apply()
      render(context, slots)
    }

    fun render(context: Context, changed: Set<Int>? = null) {
      val manager = AppWidgetManager.getInstance(context)
      val slots = bindings(context)
      for ((slot, id) in slots) {
        if (changed != null && slot !in changed) continue
        val json = id?.let { context.cards().getString("card.$it", null) }
        manager.updateAppWidget(slot, views(context, json))
      }
      val work = WorkManager.getInstance(context)
      if (slots.values.all { it == null }) {
        work.cancelUniqueWork(WORK)
      } else {
        val request = PeriodicWorkRequestBuilder<WidgetWorker>(2, TimeUnit.HOURS)
          .setInitialDelay(2, TimeUnit.HOURS).build()
        work.enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.KEEP, request)
      }
    }

    private fun views(context: Context, json: String?): RemoteViews {
      val views = RemoteViews(context.packageName, R.layout.one_widget)
      val launch = PendingIntent.getActivity(context, 0, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
      views.setOnClickPendingIntent(R.id.widget_root, launch)
      if (json.isNullOrEmpty()) {
        views.setTextViewText(R.id.widget_title, "One")
        views.setTextViewText(R.id.widget_value, "One에서 위젯 선택")
        views.setTextViewText(R.id.widget_info, "")
        views.setImageViewBitmap(R.id.widget_chart, null)
      } else {
        val card = JSONObject(json)
        val format = NumberFormat.getNumberInstance().apply {
          maximumFractionDigits = 2
          if (card.getString("unit") == "USD") minimumFractionDigits = 2
        }
        val value = format.format(card.getDouble("value"))
        val goal = if (card.getString("kind") == "ProgressRing") " / ${format.format(card.getDouble("goal"))}" else ""
        views.setTextViewText(R.id.widget_title, card.getString("title"))
        val unit = card.getString("unit")
        val label = if (unit == "%") "$value%" else "$value$goal $unit"
        val design = card.optJSONObject("canvas")
        val custom = card.has("layout") || design != null
        for (id in listOf(R.id.widget_value, R.id.widget_info)) views.setViewVisibility(id, if (custom) View.GONE else View.VISIBLE)
        views.setTextViewText(R.id.widget_value, label)
        views.setTextViewText(R.id.widget_info, card.optString("period"))
        views.setImageViewBitmap(R.id.widget_chart, when {
          design != null -> drawDesign(design)
          custom -> grid(card, label)
          else -> chart(card)
        })
        views.setContentDescription(R.id.widget_chart, label)
      }
      return views
    }

    private fun drawDesign(design: JSONObject): Bitmap {
      val bitmap = Bitmap.createBitmap(720, 400, Bitmap.Config.ARGB_8888)
      val canvas = Canvas(bitmap)
      canvas.scale(2f, 2f)
      val paint = Paint(Paint.ANTI_ALIAS_FLAG)
      paint.color = Color.parseColor(design.getString("background"))
      canvas.drawRoundRect(0f, 0f, 360f, 200f, 16f, 16f, paint)
      val layers = design.getJSONArray("layers")
      for (i in 0 until layers.length()) {
        val l = layers.getJSONObject(i)
        val x = l.getDouble("x").toFloat()
        val y = l.getDouble("y").toFloat()
        val w = l.getDouble("w").toFloat()
        val h = l.getDouble("h").toFloat()
        val radius = l.optDouble("radius", 0.0).toFloat()
        paint.color = Color.parseColor(l.getString("color"))
        paint.style = Paint.Style.FILL
        canvas.save()
        canvas.clipRect(x, y, x+w, y+h)
        when (l.getString("kind")) {
          "rect" -> canvas.drawRoundRect(x, y, x+w, y+h, radius, radius, paint)
          "ring" -> {
            val r = minOf(w,h) * 0.45f
            val cx = x + w/2
            val cy = y + h/2
            paint.style = Paint.Style.STROKE
            paint.strokeWidth = r * 0.18f
            paint.alpha = 51
            canvas.drawCircle(cx, cy, r, paint)
            paint.alpha = 255
            canvas.drawArc(cx-r, cy-r, cx+r, cy+r, -90f, 360f*l.getDouble("fraction").toFloat(), false, paint)
          }
          "bars", "line" -> {
            val points = l.getJSONArray("points")
            val step = w / maxOf(1, points.length())
            paint.strokeWidth = 2.6f
            for (j in 0 until points.length()) {
              val v = points.getDouble(j).toFloat()
              if (l.getString("kind") == "bars") {
                canvas.drawRoundRect(x+j*step, y+h*(1-v), x+(j+0.72f)*step, y+h, 3f, 3f, paint)
              } else if (points.length() == 1) canvas.drawCircle(x+w/2,y+h/2,3f,paint)
              else if (j > 0) {
                val dx = (w-4)/(points.length()-1)
                canvas.drawLine(x+2+(j-1)*dx, y+2+(h-4)*(1-points.getDouble(j-1).toFloat()), x+2+j*dx, y+2+(h-4)*(1-v), paint)
              }
            }
          }
          else -> {
            val text = l.getString("text")
            paint.isFakeBoldText = l.optBoolean("bold")
            paint.textSize = l.getDouble("size").toFloat()
            paint.textSize *= minOf(1f, w / maxOf(1f,paint.measureText(text)))
            val left = if (l.getString("kind") == "delta") x + (w - paint.measureText(text)) / 2 else x
            canvas.drawText(text, left, y + h/2 - (paint.ascent()+paint.descent())/2, paint)
          }
        }
        canvas.restore()
      }
      return bitmap
    }

    private fun grid(card: JSONObject, value: String): Bitmap {
      val rows = card.getJSONArray("layout")
      val bitmap = Bitmap.createBitmap(600, 300, Bitmap.Config.ARGB_8888)
      val canvas = Canvas(bitmap)
      val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply {
        color = Color.WHITE
        textAlign = Paint.Align.CENTER
      }
      val graphic = chart(card)
      val height = 300f / rows.length()
      for (i in 0 until rows.length()) {
        val row = rows.getJSONArray(i)
        val cells = List(row.length()) { row.getJSONObject(it) }
        val total = cells.sumOf { it.getInt("weight") }
        var x = 0f
        for (cell in cells) {
          val width = 600f * cell.getInt("weight") / total
          val cx = x + width / 2
          val cy = (i + 0.5f) * height
          val kind = cell.getString("kind")
          if (kind == "chart") {
            val ring = card.getString("kind") == "ProgressRing"
            val side = minOf(height, width) - 8f
            val w = if (ring) side else width - 10f
            val h = if (ring) side else minOf(height - 8f, w * 0.65f)
            val src = if (ring) android.graphics.Rect(120, 0, 216, 96) else null
            canvas.drawBitmap(graphic, src, RectF(cx-w/2, cy-h/2, cx+w/2, cy+h/2), paint)
          } else if (kind == "value") {
            val unit = card.getString("unit")
            val label = if (unit == "%") value else value.removeSuffix(" $unit")
            paint.isFakeBoldText = true
            paint.textSize = minOf(height * 0.56f, 96f)
            paint.textSize *= minOf(1f, (width - 12f) / maxOf(1f, paint.measureText(label)))
            val offset = if (unit == "%" || unit.isBlank()) 0f else minOf(22f, height * 0.16f)
            canvas.drawText(label, cx, cy - offset - (paint.ascent() + paint.descent()) / 2, paint)
            if (offset > 0f) {
              val baseline = cy - offset + paint.textSize * 0.66f
              paint.isFakeBoldText = false
              paint.textSize = minOf(40f, height * 0.26f)
              paint.textSize *= minOf(1f, (width - 12f) / maxOf(1f, paint.measureText(unit)))
              canvas.drawText(unit, cx, baseline - paint.ascent(), paint)
            }
          } else {
            val text = when (kind) {
              "delta" -> card.optString("change", "${NumberFormat.getNumberInstance().format(card.optDouble("delta", 0.0))}%")
              "date" -> card.optString("period")
              else -> cell.optString("text")
            }
            paint.isFakeBoldText = false
            paint.textSize = minOf(height * 0.65f, 42f)
            paint.textSize *= minOf(1f, (width - 10f) / maxOf(1f, paint.measureText(text)))
            canvas.drawText(text, cx, cy - (paint.ascent() + paint.descent()) / 2, paint)
          }
          x += width
        }
      }
      return bitmap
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

  @ReactMethod fun selected(promise: Promise) {
    context.runOnUiQueueThread {
      val ids = OneWidgetProvider.bindings(context).values.filterNotNull().distinct()
      promise.resolve(com.facebook.react.bridge.Arguments.fromList(ids))
    }
  }

  @ReactMethod fun publish(id: String, card: String, promise: Promise) {
    context.runOnUiQueueThread {
      OneWidgetProvider.publish(context, id, card)
      promise.resolve(null)
    }
  }

  @ReactMethod fun select(id: String, card: String, promise: Promise) {
    context.runOnUiQueueThread {
      val slots = OneWidgetProvider.bindings(context)
      if (card.isEmpty() || id in slots.values) {
        OneWidgetProvider.publish(context, id, card)
        return@runOnUiQueueThread promise.resolve(if (card.isEmpty()) "이 카드의 표시를 중지했습니다." else "위젯을 갱신했습니다.")
      }
      val empty = slots.entries.firstOrNull { it.value == null }
      if (empty != null) {
        OneWidgetProvider.bind(context, empty.key, id, card)
        return@runOnUiQueueThread promise.resolve("빈 One 위젯에 추가했습니다.")
      }
      val manager = AppWidgetManager.getInstance(context)
      val callback = Intent(context, OneWidgetProvider::class.java).apply {
        action = PINNED
        data = Uri.fromParts("one-widget", id, null)
        putExtra("id", id)
        putExtra("card", card)
      }
      val pending = PendingIntent.getBroadcast(context, 0, callback,
        PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_CANCEL_CURRENT or PendingIntent.FLAG_ONE_SHOT)
      val requested = runCatching {
        manager.isRequestPinAppWidgetSupported && manager.requestPinAppWidget(context.provider(), null, pending)
      }.getOrDefault(false)
      if (!requested) pending.cancel()
      promise.resolve(if (requested) "홈 화면 추가를 확인하세요." else "홈 화면에 빈 One 위젯을 추가한 후 다시 선택하세요.")
    }
  }
}

class OneWidgetPackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext) =
    when (name) {
      "OneWidget" -> OneWidgetModule(reactContext)
      "OneSecurity" -> OneSecurity(reactContext)
      else -> null
    }

  override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
    listOf("OneWidget", "OneSecurity").associateWith { ReactModuleInfo(it, it, false, false, false, false) }
  }
}
