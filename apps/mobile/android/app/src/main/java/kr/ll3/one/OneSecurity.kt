package kr.ll3.one

import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.os.Build
import android.os.PersistableBundle
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.Scope
import org.json.JSONObject
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.Promise
import okhttp3.Dns
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.net.InetAddress
import java.net.UnknownHostException
import java.util.concurrent.TimeUnit
import java.util.concurrent.Executors
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.security.KeyStore
import java.security.SecureRandom
import java.security.MessageDigest
import com.facebook.react.bridge.Arguments
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class OneSecurity(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "OneSecurity"
  override fun getConstants() = mapOf<String, Any>("dbPath" to reactApplicationContext.oneDbPath)

  companion object {
    val workers = Executors.newFixedThreadPool(3)
    val http = OkHttpClient.Builder()
      .followRedirects(false).followSslRedirects(false)
      .retryOnConnectionFailure(false).callTimeout(15, TimeUnit.SECONDS)
      .dns(object : Dns {
        override fun lookup(hostname: String): List<InetAddress> {
          val addresses = Dns.SYSTEM.lookup(hostname)
          if (addresses.any { ip ->
            ip.isAnyLocalAddress || ip.isLoopbackAddress || ip.isLinkLocalAddress || ip.isSiteLocalAddress || ip.isMulticastAddress ||
              (ip.address.size == 16 && (ip.address[0].toInt() and 0xfe) == 0xfc) ||
              (ip.address.size == 4 && ip.address[0].toInt() == 100 && (ip.address[1].toInt() and 0xc0) == 64)
          }) throw UnknownHostException()
          return addresses
        }
      }).build()
    @Synchronized internal fun key(create: Boolean, alias: String = "kr.ll3.one.credentials.v1"): SecretKey {
      val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
      (store.getKey(alias, null) as? SecretKey)?.let { return it }
      check(create)
      val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
      generator.init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setKeySize(256)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .build())
      return generator.generateKey()
    }
  }

  @ReactMethod fun copyRegistration(value: String, promise: Promise) {
    try {
      val clip = ClipData.newPlainText("One", value)
      if (Build.VERSION.SDK_INT >= 33) {
        clip.description.extras = PersistableBundle().apply {
          putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true)
        }
      }
      val clipboard = checkNotNull(reactApplicationContext.getSystemService(ClipboardManager::class.java))
      clipboard.setPrimaryClip(clip)
      promise.resolve(null)
    } catch (_: Exception) {
      promise.reject("clipboard", "복사하지 못했습니다.")
    }
  }

  @ReactMethod fun pkce(promise: Promise) {
    try {
      val rng = SecureRandom()
      fun encode(bytes: ByteArray) = Base64.encodeToString(bytes, Base64.NO_PADDING or Base64.NO_WRAP or Base64.URL_SAFE)
      fun random() = encode(ByteArray(32).also { rng.nextBytes(it) })
      val verifier = random()
      promise.resolve(Arguments.createMap().apply {
        putString("state", random())
        putString("verifier", verifier)
        putString("challenge", encode(MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray())))
      })
    } catch (_: Exception) { promise.reject("oauth", "로그인을 준비할 수 없습니다.") }
  }

  private val publicClients by lazy {
    reactApplicationContext.getSharedPreferences("one.oauth.clients", android.content.Context.MODE_PRIVATE)
  }

  @ReactMethod fun getClientId(key: String, promise: Promise) {
    promise.resolve(publicClients.getString(key, null))
  }

  @ReactMethod fun putClientId(key: String, value: String, promise: Promise) {
    publicClients.edit().putString(key, value).apply()
    promise.resolve(null)
  }

  @ReactMethod fun googleAccess(interactive: Boolean, promise: Promise) {
    fun fail() = promise.reject("google_auth", "Google 권한과 One의 Android 앱 등록을 확인하세요.")
    fun complete(result: AuthorizationResult) {
      val token = result.accessToken?.takeIf { it.isNotBlank() } ?: return fail()
      workers.execute {
        try {
          val request = Request.Builder().url("https://openidconnect.googleapis.com/v1/userinfo")
            .header("Authorization", "Bearer $token").build()
          val subject = http.newCall(request).execute().use { response ->
            check(response.isSuccessful)
            val source = checkNotNull(response.body).source()
            check(!source.request(65537L))
            JSONObject(source.readUtf8()).getString("sub").also { check(it.isNotBlank() && it != "null") }
          }
          val digest = MessageDigest.getInstance("SHA-256").digest("one:google:$subject".toByteArray())
          promise.resolve(Arguments.createMap().apply {
            putString("binding", Base64.encodeToString(digest, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING))
            putString("access", token)
          })
        } catch (_: Exception) { fail() }
      }
    }
    try {
      val client = Identity.getAuthorizationClient(reactApplicationContext)
      val request = AuthorizationRequest.builder().setRequestedScopes(listOf(
        Scope("openid"), Scope("https://www.googleapis.com/auth/cloud-platform")
      )).setOptOutIncludingGrantedScopes(true).build()
      client.authorize(request).addOnFailureListener { fail() }.addOnCanceledListener { fail() }
        .addOnSuccessListener { result ->
          if (!result.hasResolution()) complete(result)
          else if (!interactive) fail()
          else try {
            val activity = reactApplicationContext.currentActivity as? MainActivity
            checkNotNull(activity).requestGoogleAccess(checkNotNull(result.pendingIntent)) { data ->
              try { complete(client.getAuthorizationResultFromIntent(checkNotNull(data))) }
              catch (_: Exception) { fail() }
            }
          } catch (_: Exception) { fail() }
        }
    } catch (_: Exception) { fail() }
  }

  @ReactMethod fun getJson(url: String, headers: ReadableMap, form: String, promise: Promise) {
    val fields = headers.toHashMap()
    workers.execute {
      try {
        require(url.startsWith("https://"))
        val builder = Request.Builder().url(url).get()
        if (form.isNotEmpty()) builder.post(form.toRequestBody())
        for ((key, value) in fields) builder.header(key, value as String)
        http.newCall(builder.build()).execute().use { response ->
          check(response.isSuccessful || (fields["content-type"] == "application/x-www-form-urlencoded" && response.code == 400))
          val source = checkNotNull(response.body).source()
          check(!source.request(1048577L))
          promise.resolve(source.readUtf8())
        }
      } catch (_: Exception) { promise.reject("api", "API 조회에 실패했습니다.") }
    }
  }

  @ReactMethod fun seal(scope: String, value: String, promise: Promise) {
    try {
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.ENCRYPT_MODE, key(true))
      cipher.updateAAD(scope.toByteArray())
      check(cipher.iv.size == 12)
      promise.resolve(Base64.encodeToString(cipher.iv + cipher.doFinal(value.toByteArray()), Base64.NO_WRAP))
    } catch (_: Exception) { promise.reject("vault", "이 기기에 인증을 저장할 수 없습니다.") }
  }

  @ReactMethod fun open(scope: String, sealed: String, promise: Promise) {
    try {
      val bytes = Base64.decode(sealed, Base64.NO_WRAP)
      require(bytes.size > 28)
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.DECRYPT_MODE, key(false), GCMParameterSpec(128, bytes, 0, 12))
      cipher.updateAAD(scope.toByteArray())
      promise.resolve(String(cipher.doFinal(bytes, 12, bytes.size - 12), Charsets.UTF_8))
    } catch (_: Exception) { promise.reject("vault", "저장된 인증을 열 수 없습니다.") }
  }
}
