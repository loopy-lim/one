package kr.ll3.one.health

import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.response.ReadRecordsResponse
import androidx.health.connect.client.time.TimeRangeFilter
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap
import android.content.ActivityNotFoundException
import kr.ll3.one.MainActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId

class OneHealthConnectModule(reactContext: ReactApplicationContext) :
  NativeOneHealthConnectSpec(reactContext) {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private val permissions =
    setOf(
      HealthPermission.getReadPermission(StepsRecord::class),
      HealthPermission.getReadPermission(SleepSessionRecord::class),
    )

  override fun getStatus(promise: Promise) {
    promise.resolve(statusText())
  }

  override fun hasAccess(promise: Promise) {
    scope.launch {
      try {
        promise.resolve(hasGrantedAccess())
      } catch (error: Exception) {
        promise.reject(ERROR_CODE, error.message, error)
      }
    }
  }

  override fun requestAccess(promise: Promise) {
    val activity = reactApplicationContext.currentActivity as? MainActivity
    if (activity == null || sdkStatus() != HealthConnectClient.SDK_AVAILABLE) {
      promise.resolve(false)
      return
    }
    activity.runOnUiThread {
      try {
        activity.requestHealthPermissions(permissions) { granted ->
          promise.resolve(granted.containsAll(permissions))
        }
      } catch (error: ActivityNotFoundException) {
        promise.reject(ERROR_CODE, "이 기기에서는 Health Connect 권한 화면을 열 수 없습니다", error)
      } catch (error: Exception) {
        promise.reject(ERROR_CODE, error.message, error)
      }
    }
  }

  override fun readDaily(today: String, days: Double, promise: Promise) {
    scope.launch {
      try {
        promise.resolve(read(LocalDate.parse(today), days.toInt()))
      } catch (error: Exception) {
        promise.reject(ERROR_CODE, error.message, error)
      }
    }
  }

  private fun sdkStatus(): Int =
    HealthConnectClient.getSdkStatus(reactApplicationContext)

  private fun statusText(): String =
    when (sdkStatus()) {
      HealthConnectClient.SDK_AVAILABLE -> "available"
      HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "needs_update"
      else -> "unavailable"
    }

  private suspend fun hasGrantedAccess(): Boolean =
    sdkStatus() == HealthConnectClient.SDK_AVAILABLE &&
      HealthConnectClient.getOrCreate(reactApplicationContext)
        .permissionController
        .getGrantedPermissions()
        .containsAll(permissions)

  private suspend fun read(today: LocalDate, days: Int): WritableArray {
    val client = HealthConnectClient.getOrCreate(reactApplicationContext)
    val zone = ZoneId.systemDefault()
    val first = today.minusDays((days.coerceAtLeast(1) - 1).toLong())
    val range = TimeRangeFilter.between(first.atStartOfDay(zone).toInstant(), today.plusDays(1).atStartOfDay(zone).toInstant())
    val steps = mutableMapOf<LocalDate, Long>()
    val sleep = mutableMapOf<LocalDate, Double>()
    forEachPage<StepsRecord>(client, range) { record ->
      steps.merge(day(record.endTime, zone), record.count, Long::plus)
    }
    forEachPage<SleepSessionRecord>(client, range) { record ->
      val hours = Duration.between(record.startTime, record.endTime).toMillis() / 3_600_000.0
      sleep.merge(day(record.endTime, zone), hours, Double::plus)
    }
    val result = Arguments.createArray()
    var cursor = first
    while (!cursor.isAfter(today)) {
      val daySteps = steps[cursor] ?: 0L
      val daySleep = sleep[cursor]
      if (daySteps > 0L || daySleep != null) {
        val entry: WritableMap = Arguments.createMap()
        entry.putString("day", cursor.toString())
        entry.putDouble("steps", daySteps.toDouble())
        if (daySleep == null) entry.putNull("sleepHours") else entry.putDouble("sleepHours", daySleep)
        result.pushMap(entry)
      }
      cursor = cursor.plusDays(1)
    }
    return result
  }

  private suspend inline fun <reified T : Record> forEachPage(
    client: HealthConnectClient,
    range: TimeRangeFilter,
    consume: (T) -> Unit,
  ) {
    var pageToken: String? = null
    do {
      val request = ReadRecordsRequest(T::class, range, pageToken = pageToken)
      val response: ReadRecordsResponse<T> = client.readRecords(request)
      response.records.forEach(consume)
      pageToken = response.pageToken?.takeIf { it.isNotEmpty() }
    } while (pageToken != null)
  }

  private fun day(instant: Instant, zone: ZoneId): LocalDate =
    LocalDateTime.ofInstant(instant, zone).toLocalDate()

  companion object {
    private const val ERROR_CODE = "health_connect"
  }
}
