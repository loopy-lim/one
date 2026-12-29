package kr.ll3.one

import android.content.Context
import androidx.work.Worker
import androidx.work.WorkerParameters
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

class WidgetWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
  companion object {
    private val pending = ConcurrentHashMap<String, CompletableFuture<Boolean>>()

    fun finish(runId: String, success: Boolean) {
      pending[runId]?.complete(success)
    }
  }

  private val widgetId = inputData.getString("widgetId")

  private fun failed(): Result {
    if (widgetId == null) return if (runAttemptCount < 3) Result.retry() else Result.failure()
    UiThreadUtil.runOnUiThread {
      android.widget.Toast.makeText(applicationContext, "보드에서 오늘 기록을 확인해 주세요.", android.widget.Toast.LENGTH_SHORT).show()
    }
    return Result.failure()
  }

  override fun doWork(): Result {
    if (widgetId != null) {
      val slot = inputData.getInt("slot", -1)
      val elapsed = System.currentTimeMillis() - inputData.getLong("tappedAt", 0)
      if (runAttemptCount != 0 || elapsed !in 0L..60000L || OneWidgetProvider.bindings(applicationContext)[slot] != widgetId) return failed()
    }
    val host = (applicationContext as MainApplication).reactHost
    val startup = host.start()
    if (!startup.waitForCompletion(30, TimeUnit.SECONDS) || startup.isFaulted()) return failed()
    val context = host.currentReactContext ?: return failed()
    val tasks = HeadlessJsTaskContext.getInstance(context)
    val runId = UUID.randomUUID().toString()
    val result = CompletableFuture<Boolean>()
    pending[runId] = result
    try {
      UiThreadUtil.runOnUiThread {
        if (!isStopped && pending.containsKey(runId)) {
          val data = Arguments.createMap().apply {
            putString("runId", runId)
            if (widgetId != null) {
              putString("widgetId", widgetId)
              putString("quick", inputData.getString("quick"))
              putDouble("tappedAt", inputData.getLong("tappedAt", 0).toDouble())
            }
          }
          tasks.startTask(HeadlessJsTaskConfig("OneRefresh", data, 35000, true))
        }
      }
      return if (result.get(40, TimeUnit.SECONDS)) Result.success() else failed()
    } catch (_: TimeoutException) {
      return failed()
    } finally {
      pending.remove(runId)
    }
  }
}
