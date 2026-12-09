package kr.ll3.one.health

import android.content.res.Configuration
import android.graphics.Typeface
import android.os.Bundle
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import kr.ll3.one.R

class HealthConnectRationaleActivity : AppCompatActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    WindowCompat.setDecorFitsSystemWindows(window, false)
    val dark = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
    WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightStatusBars =
      dark != Configuration.UI_MODE_NIGHT_YES
    val content =
      LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        val padding = dp(24)
        setPadding(padding, dp(32), padding, padding)
      }
    content.addView(heading(R.string.health_connect_rationale_title, dp(24)))
    content.addView(body(R.string.health_connect_rationale_body, dp(28)))
    val confirm =
      Button(this).apply {
        setText(R.string.health_connect_rationale_confirm)
        setOnClickListener { finish() }
      }
    content.addView(confirm, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
    val scroll = ScrollView(this).apply { addView(content) }
    ViewCompat.setOnApplyWindowInsetsListener(scroll) { view, insets ->
      val safeArea = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      view.setPadding(safeArea.left, safeArea.top, safeArea.right, safeArea.bottom)
      insets
    }
    setContentView(scroll)
  }

  private fun heading(text: Int, bottomPadding: Int): TextView =
    TextView(this).apply {
      setText(text)
      setTextSize(22f)
      typeface = Typeface.DEFAULT_BOLD
      setPadding(0, 0, 0, bottomPadding)
    }

  private fun body(text: Int, bottomPadding: Int): TextView =
    TextView(this).apply {
      setText(text)
      setTextSize(15f)
      setLineSpacing(0f, 1.35f)
      setPadding(0, 0, 0, bottomPadding)
    }

  private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
}
