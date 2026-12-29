package kr.ll3.one

import kotlin.math.roundToInt
import kotlin.math.sqrt

internal data class WidgetSize(val width: Int, val height: Int) {
  fun columns(count: Int): Int = when {
    count == 1 || width < height * 0.60f -> 1
    count == 2 -> if (width > height * 1.25f) 2 else 1
    width >= height * (count - 1) -> count
    count == 3 -> 1
    else -> 2
  }

  companion object {
    fun content(widthDp: Int, heightDp: Int, density: Float, quick: Boolean, caption: Boolean = false): WidgetSize {
      val w = (widthDp - 12).coerceAtLeast(32)
      val footer = when {
        quick -> 44
        caption -> 20
        else -> 0
      }
      val h = (heightDp - 12 - footer).coerceAtLeast(24)
      val scale = minOf(density, 1200f / maxOf(w, h), sqrt(400000f / w / h))
      return WidgetSize((w * scale).roundToInt().coerceAtLeast(1), (h * scale).roundToInt().coerceAtLeast(1))
    }
  }
}
