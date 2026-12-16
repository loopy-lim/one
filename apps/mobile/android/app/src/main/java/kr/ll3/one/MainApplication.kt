package kr.ll3.one

import android.app.Application
import android.system.Os
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost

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
    Os.setenv("ONE_DB_PATH", "${filesDir.absolutePath}/one_personal_os.sqlite", true)
    loadReactNative(this)
  }
}
