package kr.ll3.one

import android.app.Application
import android.content.Context
import android.system.Os
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost

internal val Context.oneDbPath: String
  get() = filesDir.resolve("one_personal_os.sqlite").absolutePath

class MainApplication : Application(), ReactApplication {
  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          add(dev.unikit.bridge.UnikitBridgePackage())
          add(kr.ll3.one.health.OneHealthConnectPackage())
          add(OneWidgetPackage())
        },
    )
  }

  override fun onCreate() {
    super.onCreate()
    Os.setenv("ONE_DB_PATH", oneDbPath, true)
    loadReactNative(this)
  }
}
