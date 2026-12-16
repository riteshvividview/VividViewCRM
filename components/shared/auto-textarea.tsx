"use client";

import { forwardRef, useCallback, useLayoutEffect, useRef } from "react";

/** Fits its height to the text as the person types, so there is no drag handle to pull. */
export const AutoTextarea = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function AutoTextarea({ onInput, style, ...props }, outer) {
    const inner = useRef<HTMLTextAreaElement | null>(null);
    const fit = useCallback(() => {
      const el = inner.current;
      if (!el) return;
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight + (el.offsetHeight - el.clientHeight)}px`;
    }, []);
    // Also when the text is changed from outside (a reset, a saved value).
    useLayoutEffect(fit, [fit, props.value, props.defaultValue]);
    const setRef = (el: HTMLTextAreaElement | null) => {
      inner.current = el;
      if (typeof outer === "function") outer(el); else if (outer) outer.current = el;
    };
    return <textarea {...props} ref={setRef} style={{ ...style, resize: "none", overflow: "hidden" }} onInput={(e) => { fit(); onInput?.(e); }} />;
  },
);
