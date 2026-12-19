import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Keyboard,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";

export function useReducedMotion() {
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    let pending = true;
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", (value) => {
      pending = false;
      setReduced(value);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (pending) setReduced(value);
    });
    return () => {
      pending = false;
      subscription.remove();
    };
  }, []);
  return reduced;
}

export function ScreenFrame({
  active,
  direction,
  children,
}: {
  active: boolean;
  direction: "forward" | "back" | "initial";
  children: ReactNode;
}) {
  const { width } = useWindowDimensions();
  const distance = Math.min(96, width * 0.18);
  const progress = useRef(new Animated.Value(1)).current;
  const wasActive = useRef(false);
  useLayoutEffect(() => {
    if (!active && wasActive.current) Keyboard.dismiss();
    wasActive.current = active;
    progress.stopAnimation();
    if (!active || direction === "initial") {
      progress.setValue(1);
      return;
    }
    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: direction === "back" ? 220 : 260,
      easing: Easing.bezier(0.22, 1, 0.36, 1),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [active, direction, progress]);
  return (
    <View
      collapsable={false}
      style={[StyleSheet.absoluteFill, { opacity: active ? 1 : 0 }]}
      importantForAccessibility={active ? "auto" : "no-hide-descendants"}
      accessibilityElementsHidden={!active}
      pointerEvents={active ? "auto" : "none"}
    >
      <Animated.View
        style={{
          flex: 1,
          opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }),
          transform: [
            {
              translateX: progress.interpolate({
                inputRange: [0, 1],
                outputRange: [direction === "back" ? -distance : distance, 0],
              }),
            },
          ],
        }}
      >
        {children}
      </Animated.View>
    </View>
  );
}
