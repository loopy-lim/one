package kr.ll3.one

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.os.Bundle
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.view.View
import android.net.Uri
import android.widget.RemoteViews
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.workDataOf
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
private const val LOG = "kr.ll3.one.WIDGET_LOG"
private const val PINNED = "kr.ll3.one.WIDGET_PINNED"
private fun Context.cards() = getSharedPreferences("one.widget", Context.MODE_PRIVATE)
private fun Context.provider() = ComponentName(this, OneWidgetProvider::class.java)

internal sealed interface IconCommand {
  data class Move(val x: Float, val y: Float) : IconCommand
  data class Line(val x: Float, val y: Float) : IconCommand
  data class Quad(val cx: Float, val cy: Float, val x: Float, val y: Float) : IconCommand
  data class Cubic(val c1x: Float, val c1y: Float, val c2x: Float, val c2y: Float, val x: Float, val y: Float) : IconCommand
  data object Close : IconCommand
}

internal fun parseSvgPath(data: String): List<IconCommand>? {
  val tokens = Regex("[MLCQZ]|-?\\d*\\.?\\d+").findAll(data).map { it.value }.toList()
  if (tokens.isEmpty()) return null
  val commands = mutableListOf<IconCommand>()
  var index = 0
  var command = '\u0000'
  fun number(): Float? = tokens.getOrNull(index)?.toFloatOrNull()?.also { index++ }
  while (index < tokens.size) {
    val token = tokens[index]
    if (token.length == 1 && token[0] in "MLCQZ") {
      command = token[0]
      index++
    }
    if (command == 'Z') {
      commands += IconCommand.Close
      command = '\u0000'
      continue
    }
    when (command) {
      'M' -> {
        val x = number() ?: return null
        val y = number() ?: return null
        commands += IconCommand.Move(x, y)
        command = 'L'
      }
      'L' -> {
        val x = number() ?: return null
        val y = number() ?: return null
        commands += IconCommand.Line(x, y)
      }
      'Q' -> {
        val cx = number() ?: return null
        val cy = number() ?: return null
        val x = number() ?: return null
        val y = number() ?: return null
        commands += IconCommand.Quad(cx, cy, x, y)
      }
      'C' -> {
        val c1x = number() ?: return null
        val c1y = number() ?: return null
        val c2x = number() ?: return null
        val c2y = number() ?: return null
        val x = number() ?: return null
        val y = number() ?: return null
        commands += IconCommand.Cubic(c1x, c1y, c2x, c2y, x, y)
      }
      else -> return null
    }
  }
  return commands
}

private fun svgPath(data: String, left: Float, top: Float, width: Float, height: Float): Path? {
  val commands = parseSvgPath(data) ?: return null
  val path = Path()
  val sx = width / 24f
  val sy = height / 24f
  fun px(value: Float) = left + value * sx
  fun py(value: Float) = top + value * sy
  for (command in commands) {
    when (command) {
      is IconCommand.Move -> path.moveTo(px(command.x), py(command.y))
      is IconCommand.Line -> path.lineTo(px(command.x), py(command.y))
      is IconCommand.Quad -> path.quadTo(px(command.cx), py(command.cy), px(command.x), py(command.y))
      is IconCommand.Cubic -> path.cubicTo(
        px(command.c1x), py(command.c1y), px(command.c2x), py(command.c2y), px(command.x), py(command.y),
      )
      IconCommand.Close -> path.close()
    }
  }
  return path
}

class OneWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = render(context)

  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, slot: Int, options: Bundle) {
    val id = bindings(context)[slot] ?: return
    manager.updateAppWidget(slot, views(context, slot, id, context.cards().getString("card.$id", null), options))
  }

  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == LOG) {
      val id = intent.data?.lastPathSegment ?: return
      val slot = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, -1)
      if (bindings(context)[slot] != id) return
      val label = intent.data?.getQueryParameter("quick") ?: return
      val work = OneTimeWorkRequestBuilder<WidgetWorker>()
        .setInputData(workDataOf("widgetId" to id, "slot" to slot, "quick" to label, "tappedAt" to System.currentTimeMillis()))
        .build()
      WorkManager.getInstance(context).enqueue(work)
      return
    }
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
      if (id != null && id !in remaining) edit.remove("card.$id").remove("stale.$id")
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
        edit.remove("card.$id").remove("stale.$id")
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
        manager.updateAppWidget(slot, views(context, slot, id, json, manager.getAppWidgetOptions(slot)))
      }
      val work = WorkManager.getInstance(context)
      if (slots.values.all { it == null }) {
        work.cancelUniqueWork(WORK)
      } else {
        val request = PeriodicWorkRequestBuilder<WidgetWorker>(15, TimeUnit.MINUTES)
          .setInitialDelay(15, TimeUnit.MINUTES).build()
        work.enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.UPDATE, request)
      }
    }

    private fun views(context: Context, slot: Int, widgetId: String?, json: String?, options: Bundle): RemoteViews {
      val views = RemoteViews(context.packageName, R.layout.one_widget)
      val uri = Uri.parse("kr.ll3.one://widget").buildUpon().appendPath(widgetId.orEmpty()).build()
      val open = Intent(Intent.ACTION_VIEW, uri, context, MainActivity::class.java)
      views.setOnClickPendingIntent(R.id.widget_root, PendingIntent.getActivity(context, slot, open, PendingIntent.FLAG_IMMUTABLE))
      val card = json?.takeIf { it.isNotEmpty() }?.let { JSONObject(it) }
      val design = card?.optJSONObject("canvas")
      val color = Color.parseColor(design?.getString("background") ?: "#14203A")
      val landscape = context.resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE
      val width = options.getInt(if (landscape) AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH else AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH)
      val height = options.getInt(if (landscape) AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT else AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT)
      val size = WidgetSize.content(
        width.takeIf { it > 0 } ?: 180,
        height.takeIf { it > 0 } ?: 110,
        context.resources.displayMetrics.density,
      )
      val backdrop = Bitmap.createBitmap(size.width, size.height, Bitmap.Config.ARGB_8888)
      val backdropRadius = minOf(size.width, size.height) * 0.13f
      Canvas(backdrop).drawRoundRect(0f, 0f, size.width.toFloat(), size.height.toFloat(), backdropRadius, backdropRadius, Paint(Paint.ANTI_ALIAS_FLAG).apply { this.color = color })
      views.setImageViewBitmap(R.id.widget_background, backdrop)
      val quick = card?.optString("quick").orEmpty()
      val title = card?.optString("title").orEmpty()
      val layers = design?.optJSONArray("layers")
      val named = layers != null && (0 until layers.length()).any { layers.getJSONObject(it).optString("text") == title }
      val needsName = !named && (design != null || card?.has("layout") == true)
      val stale = card != null && context.cards().getBoolean("stale.$widgetId", false)
      val caption = stale || needsName
      views.setViewVisibility(R.id.widget_caption, if (caption) View.VISIBLE else View.GONE)
      if (caption) {
        views.setTextViewText(R.id.widget_caption, if (stale) "갱신 실패 · 이전 값" else title)
      }
      views.setViewVisibility(R.id.widget_log, if (quick.isEmpty()) View.GONE else View.VISIBLE)
      if (quick.isNotEmpty()) {
        val log = Intent(context, OneWidgetProvider::class.java).setAction(LOG)
          .setData(uri.buildUpon().appendQueryParameter("quick", quick).build())
          .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, slot)
        views.setTextViewText(R.id.widget_log, quick)
        views.setContentDescription(R.id.widget_log, "$title, $quick 실행")
        views.setOnClickPendingIntent(R.id.widget_log, PendingIntent.getBroadcast(context, slot, log, PendingIntent.FLAG_IMMUTABLE))
      }
      views.setViewVisibility(R.id.widget_value, if (card == null) View.VISIBLE else View.GONE)
      views.setViewVisibility(R.id.widget_chart, if (card == null) View.GONE else View.VISIBLE)
      if (card == null) {
        views.setImageViewBitmap(R.id.widget_chart, null)
      } else {
        val format = NumberFormat.getNumberInstance().apply {
          maximumFractionDigits = 2
          if (card.getString("unit") == "USD") minimumFractionDigits = 2
        }
        val value = format.format(card.getDouble("value"))
        val goal = if (card.getString("kind") == "ProgressRing") " / ${format.format(card.getDouble("goal"))}" else ""
        val unit = card.getString("unit")
        val label = if (unit == "%") "$value%" else "$value$goal $unit"
        val metrics = card.optJSONArray("metrics")
        val readings = if (metrics == null) listOf(card.getString("title") to label) else
          List(metrics.length()) { index ->
            val cell = metrics.getJSONObject(index)
            val suffix = cell.getString("unit")
            cell.getString("label") to (cell.getString("amount") + if (suffix == "%") "%" else " $suffix")
          }
        views.setImageViewBitmap(R.id.widget_chart, when {
          design != null -> drawDesign(design, size)
          card.has("layout") -> grid(card, label, size)
          else -> readingsBitmap(size, readings, card)
        })
        val summary = readings.joinToString(", ") { "${it.first} ${it.second}" }
        val freshness = if (stale) "갱신 실패, 이전 값, " else ""
        views.setContentDescription(R.id.widget_chart, "$freshness$summary, ${card.optString("period")}, 보드에서 열기")
      }
      return views
    }

    private fun readingsBitmap(size: WidgetSize, readings: List<Pair<String, String>>, card: JSONObject): Bitmap {
      val bitmap = Bitmap.createBitmap(size.width, size.height, Bitmap.Config.ARGB_8888)
      val canvas = Canvas(bitmap)
      val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply { textAlign = Paint.Align.CENTER }
      val columns = size.columns(readings.size)
      val rows = (readings.size + columns - 1) / columns
      val single = readings.size == 1
      val wide = single && size.width > size.height * 1.7f
      val footer = minOf(size.height * 0.14f, size.width * 0.11f)
      val contentHeight = size.height - footer
      val w = size.width.toFloat() / columns * (if (wide) 0.55f else 1f)
      val h = contentHeight / rows * (if (single && !wide) 0.57f else 1f)
      readings.forEachIndexed { index, (name, value) ->
        val x = (index % columns + 0.5f) * w
        val top = index / columns * h
        fun line(text: String, center: Float, fontSize: Float, bold: Boolean) {
          paint.color = if (bold) Color.WHITE else Color.rgb(180, 201, 240)
          paint.isFakeBoldText = bold
          paint.textSize = fontSize
          paint.textSize *= minOf(1f, w * 0.90f / maxOf(1f, paint.measureText(text)))
          canvas.drawText(text, x, top + h * center - (paint.ascent() + paint.descent()) / 2, paint)
        }
        line(value.trim(), 0.37f, minOf(w * 0.29f, h * 0.46f), true)
        line(name, 0.77f, minOf(w * 0.16f, h * 0.24f), false)
      }
      val period = card.optString("period")
      paint.color = Color.rgb(155, 177, 215)
      paint.isFakeBoldText = false
      paint.textSize = footer * 0.72f
      paint.textSize *= minOf(1f, size.width * 0.9f / maxOf(1f, paint.measureText(period)))
      canvas.drawText(period, size.width / 2f, contentHeight + footer/2 - (paint.ascent() + paint.descent()) / 2, paint)
      if (single) {
        val left = if (wide) w else 0f
        val top = if (wide) 0f else h
        val area = RectF(left, top, size.width.toFloat(), contentHeight)
        val ring = card.getString("kind") == "ProgressRing"
        val side = minOf(area.width(), area.height()) * 0.86f
        val bounds = if (ring) RectF(area.centerX()-side/2, area.centerY()-side/2, area.centerX()+side/2, area.centerY()+side/2)
          else area.apply { inset(width()*0.07f, height()*0.14f) }
        val src = if (ring) android.graphics.Rect(120, 0, 216, 96) else null
        canvas.drawBitmap(chart(card), src, bounds, paint)
      }
      return bitmap
    }

    private fun drawDesign(design: JSONObject, size: WidgetSize): Bitmap {
      val bitmap = Bitmap.createBitmap(size.width, size.height, Bitmap.Config.ARGB_8888)
      val canvas = Canvas(bitmap)
      val corner = minOf(size.width, size.height) * 0.13f
      canvas.clipPath(Path().apply {
        addRoundRect(0f, 0f, size.width.toFloat(), size.height.toFloat(), corner, corner, Path.Direction.CW)
      })
      val scale = minOf(size.width / 360f, size.height / 200f)
      val offsetX = (size.width - 360f * scale) / 2f
      val offsetY = (size.height - 200f * scale) / 2f
      val paint = Paint(Paint.ANTI_ALIAS_FLAG)
      val layers = design.getJSONArray("layers")
      for (i in 0 until layers.length()) {
        val l = layers.getJSONObject(i)
        val x = offsetX + l.getDouble("x").toFloat() * scale
        val y = offsetY + l.getDouble("y").toFloat() * scale
        val w = l.getDouble("w").toFloat() * scale
        val h = l.getDouble("h").toFloat() * scale
        val radius = l.optDouble("radius", 0.0).toFloat() * scale
        paint.color = Color.parseColor(l.getString("color"))
        paint.style = Paint.Style.FILL
        paint.strokeCap = Paint.Cap.BUTT
        paint.strokeJoin = Paint.Join.MITER
        paint.isFakeBoldText = false
        canvas.save()
        canvas.clipRect(x, y, x+w, y+h)
        when (l.getString("kind")) {
          "rect" -> canvas.drawRoundRect(x, y, x+w, y+h, radius, radius, paint)
          "image" -> {
            val icon = svgPath(l.optString("path"), x, y, w, h)
            if (icon != null) {
              paint.style = Paint.Style.STROKE
              paint.strokeWidth = maxOf(1.2f * scale, minOf(w, h) * 0.075f)
              paint.strokeCap = Paint.Cap.BUTT
              paint.strokeJoin = Paint.Join.MITER
              canvas.drawPath(icon, paint)
            } else {
              canvas.drawCircle(x + w / 2, y + h / 2, minOf(w, h) * 0.18f, paint)
            }
          }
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
            paint.strokeWidth = 2.6f * scale
            for (j in 0 until points.length()) {
              val v = points.getDouble(j).toFloat()
              if (l.getString("kind") == "bars") {
                canvas.drawRoundRect(x+j*step, y+h*(1-v), x+(j+0.72f)*step, y+h, 3f * scale, 3f * scale, paint)
              } else if (points.length() == 1) canvas.drawCircle(x+w/2,y+h/2,3f * scale,paint)
              else if (j > 0) {
                val dx = (w-4*scale)/(points.length()-1)
                canvas.drawLine(x+2*scale+(j-1)*dx, y+2*scale+(h-4*scale)*(1-points.getDouble(j-1).toFloat()), x+2*scale+j*dx, y+2*scale+(h-4*scale)*(1-v), paint)
              }
            }
          }
          else -> {
            val text = l.getString("text")
            paint.isFakeBoldText = l.optBoolean("bold")
            paint.textSize = minOf(h / 1.25f, l.optDouble("size", 14.0).toFloat() * scale)
            paint.textSize *= minOf(1f, w / maxOf(1f,paint.measureText(text)))
            val left = if (l.getString("kind") == "delta") x + (w - paint.measureText(text)) / 2 else x
            canvas.drawText(text, left, y + h/2 - (paint.ascent()+paint.descent())/2, paint)
          }
        }
        canvas.restore()
      }
      return bitmap
    }

    private fun grid(card: JSONObject, value: String, size: WidgetSize): Bitmap {
      val rows = card.getJSONArray("layout")
      val bitmap = Bitmap.createBitmap(size.width, size.height, Bitmap.Config.ARGB_8888)
      val canvas = Canvas(bitmap)
      val scale = minOf(size.width / 600f, size.height / 300f)
      canvas.scale(scale, scale)
      val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply {
        color = Color.WHITE
        textAlign = Paint.Align.CENTER
      }
      val graphic = chart(card)
      val height = size.height / scale / rows.length()
      for (i in 0 until rows.length()) {
        val row = rows.getJSONArray(i)
        val cells = List(row.length()) { row.getJSONObject(it) }
        val total = cells.sumOf { it.getInt("weight") }
        var x = 0f
        for (cell in cells) {
          val width = size.width / scale * cell.getInt("weight") / total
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

  @ReactMethod fun setStale(id: String, stale: Boolean, promise: Promise) {
    context.runOnUiQueueThread {
      val slots = OneWidgetProvider.bindings(context).filterValues { it == id }.keys
      if (slots.isNotEmpty() && context.cards().getBoolean("stale.$id", false) != stale) {
        context.cards().edit().putBoolean("stale.$id", stale).apply()
        OneWidgetProvider.render(context, slots)
      }
      promise.resolve(null)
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
      "OneCodex" -> OneCodex(reactContext)
      else -> null
    }

  override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
    listOf("OneWidget", "OneSecurity", "OneCodex").associateWith { ReactModuleInfo(it, it, false, false, false, false) }
  }
}
