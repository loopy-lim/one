package kr.ll3.one

import android.os.SystemClock
import android.util.Base64
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import okhttp3.FormBody
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec

private const val DEVICE = "https://auth.openai.com/api/accounts/deviceauth"
private const val TOKEN = "https://auth.openai.com/oauth/token"
private const val CODEX = "https://chatgpt.com/backend-api/codex"
private const val RESPONSES = "$CODEX/responses"
private const val USAGE = "https://chatgpt.com/backend-api/wham/usage"
private val sessionLock = Any()
private const val MODELS = "$CODEX/models?client_version=0.172.0"
private const val DEFAULT_MODEL = "gpt-6-luna"
private const val CLIENT = "app_EMoamEEZ73f0CkXaXp7hrann"
private const val ALIAS = "kr.ll3.one.codex.v1"
private class CodexFailure(val detail: String, val code: String = "codex") : Exception()
private class Unauthorized : Exception()
private data class Ticket(val id: String, val device: String, val code: String, val interval: Long, val expires: Long, var next: Long)

internal data class CodexWindow(val seconds: Int, val used: Double, val resetAt: Long?)

internal fun codexWindows(response: JSONObject): List<CodexWindow> {
  val limits = response.optJSONObject("rate_limit") ?: return emptyList()
  return listOf("primary_window", "secondary_window").mapNotNull { key ->
    val window = limits.optJSONObject(key) ?: return@mapNotNull null
    val seconds = (window.opt("limit_window_seconds") as? Number)?.toDouble()
    if (seconds != 18000.0 && seconds != 604800.0) return@mapNotNull null
    val used = (window.opt("used_percent") as? Number)?.toDouble() ?: return@mapNotNull null
    if (used !in 0.0..100.0) return@mapNotNull null
    val reset = (window.opt("reset_at") as? Number)?.toLong()?.takeIf { it in 1..253402300799L }
    CodexWindow(seconds.toInt(), used, reset)
  }.distinctBy { it.seconds }.sortedBy { it.seconds }
}

internal fun codexModelIds(models: JSONArray): List<String> {
  val slug = Regex("[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}")
  return (0 until models.length()).mapNotNull { models.optJSONObject(it) }
    .filter { it.optString("visibility") == "list" }
    .filter { model ->
      val inputs = model.optJSONArray("input_modalities")
      inputs == null || (0 until inputs.length()).any { inputs.optString(it) == "text" }
    }
    .sortedBy { it.optInt("priority", Int.MAX_VALUE) }
    .mapNotNull { (it.opt("slug") as? String)?.takeIf(slug::matches) }.distinct()
}

class OneCodex(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "OneCodex"
  private val prefs = context.getSharedPreferences(ALIAS, 0)
  private val http = OneSecurity.http.newBuilder().callTimeout(90, TimeUnit.SECONDS).readTimeout(60, TimeUnit.SECONDS).build()
  private val worker = Executors.newSingleThreadExecutor()
  @Volatile private var pending: Ticket? = null
  private val lock = Any()
  private var offeredModels = emptySet<String>()
  private val selectedModel get() = prefs.getString("model", null) ?: DEFAULT_MODEL

  private fun run(promise: Promise, work: () -> Any?) {
    worker.execute {
      try { promise.resolve(synchronized(sessionLock) { work() }) }
      catch (failure: CodexFailure) { promise.reject(failure.code, failure.detail) }
      catch (_: Unauthorized) { promise.reject("codex", "Codex 인증이 만료되었습니다. 연결을 해제하고 다시 로그인하세요.") }
      catch (_: Exception) { promise.reject("codex", "Codex 연결을 확인할 수 없습니다. 네트워크와 로그인 상태를 확인하세요.") }
    }
  }

  private fun request(url: String, data: JSONObject?, bearer: String? = null, form: FormBody? = null, waiting: Boolean = false): JSONObject? {
    val builder = Request.Builder().url(url).header("User-Agent", "One/0.1 (Android; Codex integration)")
    if (url == MODELS || url == USAGE) builder.get().header("Accept", "application/json")
    else builder.post(form ?: checkNotNull(data).toString().toRequestBody("application/json".toMediaType()))
    if (bearer != null) {
      builder.header("Authorization", "Bearer $bearer").header("originator", "one_android")
      if (url == RESPONSES) builder.header("Accept", "text/event-stream").header("OpenAI-Beta", "responses=experimental")
      val payload = String(Base64.decode(bearer.split('.')[1], Base64.URL_SAFE or Base64.NO_WRAP), Charsets.UTF_8)
      val account = JSONObject(payload).optJSONObject("https://api.openai.com/auth")?.optString("chatgpt_account_id")
      if (!account.isNullOrBlank()) builder.header("ChatGPT-Account-Id", account)
    }
    val client = if (url == RESPONSES) http else OneSecurity.http
    client.newCall(builder.build()).execute().use { response ->
      if (waiting && response.code in listOf(403, 404)) return null
      if (url == TOKEN && data?.optString("grant_type") == "refresh_token" && response.code in listOf(400, 401)) {
        val source = checkNotNull(response.body).source()
        val reason = if (source.request(65537)) "" else runCatching {
          val error = JSONObject(source.readUtf8())
          error.optJSONObject("error")?.optString("code") ?: error.optString("error")
        }.getOrDefault("")
        if (response.code == 401 || reason in setOf("invalid_grant", "refresh_token_expired", "refresh_token_reused", "refresh_token_invalidated")) {
          check(prefs.edit().remove("session").putBoolean("expired", true).commit())
          throw Unauthorized()
        }
      }
      if (response.code == 401) throw Unauthorized()
      if (response.code == 429) throw CodexFailure("Codex 요청 한도에 도달했습니다. 잠시 후 다시 시도하세요.")
      if (!response.isSuccessful) {
        throw CodexFailure("Codex 요청 실패 (HTTP ${response.code}).", "codex_http_${response.code}")
      }
      val source = checkNotNull(response.body).source()
      if (url != RESPONSES) {
        check(!source.request(if (url == MODELS) 4_194_305L else 131_073L))
        return JSONObject(source.readUtf8())
      }
      var remaining = 2_097_152L
      while (!source.exhausted() && remaining > 0) {
        val line = source.readUtf8LineStrict(remaining)
        remaining -= line.toByteArray().size + 1
        if (!line.startsWith("data:")) continue
        val raw = line.drop(5).trim()
        if (raw == "[DONE]") break
        val event = JSONObject(raw)
        when (event.optString("type")) {
          "response.completed" -> return event.getJSONObject("response")
          "error", "response.failed", "response.incomplete" -> throw CodexFailure("Codex가 생성을 마치지 못했습니다. 요청을 줄이거나 계정 한도를 확인하세요.")
        }
      }
      throw CodexFailure("Codex 응답이 중단됐습니다. 다시 시도하세요.")
    }
  }

  private fun save(tokens: JSONObject, previous: String? = null) {
    check(tokens.getString("access_token").isNotBlank())
    val refresh = tokens.optString("refresh_token").takeIf { it.isNotBlank() && it != "null" } ?: checkNotNull(previous)
    val data = JSONObject().put("access", tokens.getString("access_token")).put("refresh", refresh)
      .put("until", System.currentTimeMillis() + tokens.optLong("expires_in", 3600).coerceIn(60, 864000) * 1000)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, OneSecurity.key(true, ALIAS))
    check(cipher.iv.size == 12)
    val sealed = Base64.encodeToString(cipher.iv + cipher.doFinal(data.toString().toByteArray()), Base64.NO_WRAP)
    val editor = prefs.edit().remove("expired").putString("session", sealed)
    if (previous == null) {
      offeredModels = emptySet()
      editor.remove("model").remove("quotaBinding")
    }
    check(editor.commit())
  }

  private fun read(): JSONObject {
    val raw = prefs.getString("session", null) ?: throw Unauthorized()
    val bytes = Base64.decode(raw, Base64.NO_WRAP)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, OneSecurity.key(false, ALIAS), GCMParameterSpec(128, bytes, 0, 12))
    return JSONObject(String(cipher.doFinal(bytes, 12, bytes.size - 12), Charsets.UTF_8))
  }

  @ReactMethod fun status(promise: Promise) = run(promise) {
    val state = when {
      prefs.getBoolean("expired", false) -> "expired"
      !prefs.contains("session") -> "off"
      runCatching { read() }.isSuccess -> "ready"
      else -> "locked"
    }
    Arguments.createMap().apply {
      putString("state", state)
      if (state == "ready") putString("model", selectedModel)
    }
  }

  @ReactMethod fun begin(promise: Promise) = run(promise) {
    check(!prefs.contains("session"))
    val data = checkNotNull(request("$DEVICE/usercode", JSONObject().put("client_id", CLIENT)))
    val code = data.optString("user_code", data.optString("usercode"))
    check(code.matches(Regex("[A-Za-z0-9-]{4,32}")))
    val interval = data.optLong("interval", 5).coerceAtLeast(5) * 1000
    check(interval in 5000..900000)
    val now = SystemClock.elapsedRealtime()
    val ticket = Ticket(UUID.randomUUID().toString(), data.getString("device_auth_id"), code, interval, now + 900000, now + interval)
    pending = ticket
    Arguments.createMap().apply {
      putString("id", ticket.id)
      putString("code", code)
      putInt("interval", interval.toInt())
    }
  }

  @ReactMethod fun cancel(id: String, promise: Promise) {
    synchronized(lock) { if (pending?.id == id) pending = null }
    promise.resolve(null)
  }

  @ReactMethod fun poll(id: String, promise: Promise) = run(promise) {
    val ticket = pending?.takeIf { it.id == id } ?: throw CodexFailure("로그인을 다시 시작하세요.")
    val now = SystemClock.elapsedRealtime()
    if (now >= ticket.expires) throw CodexFailure("인증 시간이 지났습니다. 새 코드를 요청하세요.")
    if (now < ticket.next) return@run false
    ticket.next = now + ticket.interval
    val result = request("$DEVICE/token", JSONObject().put("device_auth_id", ticket.device).put("user_code", ticket.code), waiting = true) ?: return@run false
    check(pending === ticket)
    val form = FormBody.Builder().add("grant_type", "authorization_code").add("client_id", CLIENT)
      .add("redirect_uri", "https://auth.openai.com/deviceauth/callback")
      .add("code", result.getString("authorization_code")).add("code_verifier", result.getString("code_verifier")).build()
    val tokens = checkNotNull(request(TOKEN, null, form = form))
    synchronized(lock) {
      check(pending === ticket && SystemClock.elapsedRealtime() < ticket.expires)
      save(tokens)
      pending = null
    }
    true
  }

  @ReactMethod fun disconnect(promise: Promise) = run(promise) {
    pending = null
    offeredModels = emptySet()
    check(prefs.edit().clear().commit())
    null
  }

  private fun renew(refresh: String): JSONObject {
    val grant = JSONObject().put("grant_type", "refresh_token").put("client_id", CLIENT).put("refresh_token", refresh)
    save(checkNotNull(request(TOKEN, grant)), refresh)
    return read()
  }

  private fun authorized(url: String, body: JSONObject? = null): JSONObject {
    val session = read()
    val expired = session.getLong("until") <= System.currentTimeMillis() + 60000
    val current = if (expired) renew(session.getString("refresh")) else session
    val response = try { request(url, body, current.getString("access")) } catch (failure: Unauthorized) {
      if (expired) throw failure
      request(url, body, renew(current.getString("refresh")).getString("access"))
    }
    return checkNotNull(response)
  }

  @ReactMethod fun quota(binding: String, promise: Promise) = run(promise) {
    val current = prefs.getString("quotaBinding", null)
    if (binding.isNotEmpty() && binding != current) {
      throw CodexFailure("로그인이 변경됐습니다. 구독 한도를 다시 연결하세요.", "codex_binding_changed")
    }
    val windows = codexWindows(authorized(USAGE))
    val id = current ?: UUID.randomUUID().toString().also {
      check(prefs.edit().putString("quotaBinding", it).commit())
    }
    Arguments.createMap().apply {
      putString("binding", id)
      putArray("windows", Arguments.createArray().apply {
        windows.forEach { window ->
          pushMap(Arguments.createMap().apply {
            putInt("seconds", window.seconds)
            putDouble("used", window.used)
            window.resetAt?.let { putDouble("resetAt", it.toDouble()) }
          })
        }
      })
    }
  }

  @ReactMethod fun models(promise: Promise) = run(promise) {
    val choices = codexModelIds(authorized(MODELS).getJSONArray("models"))
    if (choices.isEmpty()) throw CodexFailure("선택할 수 있는 모델이 없습니다.")
    offeredModels = choices.toSet()
    Arguments.createArray().apply { choices.forEach { pushString(it) } }
  }

  @ReactMethod fun selectModel(id: String, promise: Promise) = run(promise) {
    check(prefs.contains("session") && id in offeredModels)
    check(prefs.edit().putString("model", id).commit())
    null
  }

  @ReactMethod fun generate(prompt: String, promise: Promise) = run(promise) {
    require(prompt.length in 1..131072)
    val input = JSONObject().put("type", "message").put("role", "user")
      .put("content", JSONArray().put(JSONObject().put("type", "input_text").put("text", prompt)))
    val model = selectedModel
    val body = JSONObject().put("model", model).put("stream", true).put("store", false)
      .put("instructions", "One 위젯의 선언형 설정을 작성하세요. 질문 또는 설정 JSON 객체 하나만 출력하세요. 코드나 도구는 실행하지 마세요.")
      .put("input", JSONArray().put(input))
    if (model == DEFAULT_MODEL) body.put("reasoning", JSONObject().put("effort", "low"))
    val items = authorized(RESPONSES, body).getJSONArray("output")
    val answer = StringBuilder()
    for (i in 0 until items.length()) {
      val message = items.getJSONObject(i)
      if (message.optString("type") != "message" || message.optString("role") != "assistant") continue
      val content = message.getJSONArray("content")
      for (j in 0 until content.length()) {
        val part = content.getJSONObject(j)
        if (part.optString("type") == "output_text") answer.append(part.getString("text"))
      }
    }
    if (answer.length !in 1..65536) throw CodexFailure("위젯 설정을 받지 못했습니다. 요청을 더 짧게 입력하세요.")
    answer.toString()
  }

  override fun invalidate() {
    synchronized(lock) { pending = null }
    worker.shutdownNow()
    super.invalidate()
  }
}
