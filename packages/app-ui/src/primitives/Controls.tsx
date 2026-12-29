import type { ComponentProps } from "react";
import { Button as UnikitButton, Input as UnikitInput } from "@unikit-bridge/ui";
import type { BridgeKeyEvent } from "@unikit-bridge/ui/primitives";

export function submitOnEnter(submit: () => void) {
  return (event: BridgeKeyEvent & { nativeEvent?: KeyboardEvent; repeat?: boolean }) => {
    if (
      event.key !== "Enter" ||
      event.shiftKey ||
      event.nativeEvent?.isComposing ||
      event.nativeEvent?.keyCode === 229
    )
      return;
    event.preventDefault();
    if (!event.repeat) submit();
  };
}

export function Button({ className, size, ...props }: ComponentProps<typeof UnikitButton>) {
  const small = size === "sm" || size === "xs";
  const dimensions = size?.startsWith("icon")
    ? size === "icon-sm" || size === "icon-xs"
      ? "size-9"
      : "size-10"
    : small
      ? "h-auto min-h-9 max-w-full py-1.5"
      : "h-auto min-h-10 max-w-full py-2";
  return (
    <UnikitButton
      {...props}
      size={size}
      className={`${dimensions} web:duration-150 web:active:scale-95 web:motion-reduce:transition-none web:motion-reduce:active:scale-100 ${className ?? ""}`}
    />
  );
}

export function Input({ className, ...props }: ComponentProps<typeof UnikitInput>) {
  return (
    <UnikitInput
      {...props}
      className={`h-10 web:motion-reduce:transition-none ${className ?? ""}`}
    />
  );
}
