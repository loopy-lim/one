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

  private fun failed(): Result = if (runAttemptCount < 3) Result.retry() else Result.failure()

  override fun doWork(): Result {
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
          val data = Arguments.createMap().apply { putString("runId", runId) }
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
