package kr.ll3.one

import androidx.health.connect.client.PermissionController
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

class MainActivity : ReactActivity() {
  private var healthPermissionResult: ((Set<String>) -> Unit)? = null
  private val healthPermissionLauncher =
    registerForActivityResult(PermissionController.createRequestPermissionResultContract()) { granted ->
      val callback = healthPermissionResult
      healthPermissionResult = null
      callback?.invoke(granted)
    }

  fun requestHealthPermissions(permissions: Set<String>, callback: (Set<String>) -> Unit) {
    check(healthPermissionResult == null) { "Health Connect 권한 요청이 이미 진행 중입니다" }
    healthPermissionResult = callback
    try {
      healthPermissionLauncher.launch(permissions)
    } catch (error: Exception) {
      healthPermissionResult = null
      throw error
    }
  }

  override fun getMainComponentName(): String = "One"

  override fun createReactActivityDelegate(): ReactActivityDelegate =
    DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)
}
