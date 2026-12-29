package kr.ll3.one

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class WidgetSizeTest {
  @Test fun resizingChangesContentAndReflowsReadings() {
    val compact = WidgetSize.content(140, 140, 2f, false)
    val wide = WidgetSize.content(320, 140, 2f, false)
    assertEquals(WidgetSize(256, 256), compact)
    assertEquals(1, compact.columns(2))
    assertEquals(2, wide.columns(2))
    assertEquals(3, wide.columns(3))
    assertEquals(2, compact.columns(4))
    assertEquals(2, WidgetSize.content(158, 197, 3f, false).columns(4))
    assertEquals(1, WidgetSize.content(140, 320, 2f, false).columns(4))
    assertEquals(4, WidgetSize.content(460, 120, 2f, false).columns(4))
    assertEquals(88, wide.height - WidgetSize.content(320, 140, 2f, true).height)
    assertEquals(40, wide.height - WidgetSize.content(320, 140, 2f, false, caption = true).height)
  }

  @Test fun largeFoldableStaysWithinBitmapBudget() {
    val size = WidgetSize.content(800, 640, 3.5f, false)
    assertTrue(size.width * size.height < 401000)
    assertEquals(788f / 628f, size.width.toFloat() / size.height, 0.005f)
  }
}
