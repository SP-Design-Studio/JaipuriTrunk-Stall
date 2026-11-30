"use client";

import Icon from "./Icon";
import { exitModal } from "@/lib/exitGhost";
import { useEffect } from "react";

/** A centred sheet over a dimmed screen. Escape or a tap outside closes it. */
export default function Modal({
  title,
  onClose,
  children,
  wide = false,
  large = false,
  still = false,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
  /** Wide enough for two columns on an iPad in landscape. */
  large?: boolean;
  /**
   * No entrance movement on the panel. For a panel that holds something drawn into
   * an image the moment it opens (the receipt), which an animation in progress
   * would spoil.
   */
  still?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      ref={exitModal}
      className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-2 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`${still ? "" : "modal-panel"} bg-cream border-maroon/20 my-auto w-full rounded-2xl p-4 sm:p-5 ${large ? "max-w-3xl" : wide ? "max-w-md" : "max-w-sm"} border shadow-2xl`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-display text-maroon text-xl">{title}</h3>
          <button
            onClick={onClose}
            aria-label="Close"
            className="text-ink/50 hover:text-maroon hover:bg-petal -mr-2 inline-flex size-11 items-center justify-center transition-colors"
          >
            <Icon name="x" className="size-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
