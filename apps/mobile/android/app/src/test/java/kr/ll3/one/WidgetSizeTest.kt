package kr.ll3.one

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WidgetSizeTest {
  @Test fun resizingChangesContentAndReflowsReadings() {
    val compact = WidgetSize.content(140, 140, 2f)
    val wide = WidgetSize.content(320, 140, 2f)
    assertEquals(WidgetSize(280, 280), compact)
    assertEquals(1, compact.columns(2))
    assertEquals(2, wide.columns(2))
    assertEquals(3, wide.columns(3))
    assertEquals(2, compact.columns(4))
    assertEquals(2, WidgetSize.content(158, 197, 3f).columns(4))
    assertEquals(1, WidgetSize.content(140, 320, 2f).columns(4))
    assertEquals(4, WidgetSize.content(460, 120, 2f).columns(4))
  }

  @Test fun largeFoldableStaysWithinBitmapBudget() {
    val size = WidgetSize.content(800, 640, 3.5f)
    assertTrue(size.width * size.height < 401000)
    assertEquals(800f / 640f, size.width.toFloat() / size.height, 0.005f)
  }
}


class WidgetIconPathTest {
  @Test fun parsesCanvasIconCommands() {
    val commands = parseSvgPath("M12 3 C10 6 5 10 5 14 Q7 15 8 16 L9 17 Z")
    assertEquals(
      listOf(
        IconCommand.Move(12f, 3f),
        IconCommand.Cubic(10f, 6f, 5f, 10f, 5f, 14f),
        IconCommand.Quad(7f, 15f, 8f, 16f),
        IconCommand.Line(9f, 17f),
        IconCommand.Close,
      ),
      commands,
    )
  }

  @Test fun rejectsMalformedIconPaths() {
    assertNull(parseSvgPath(""))
    assertNull(parseSvgPath("M12"))
  }
}
