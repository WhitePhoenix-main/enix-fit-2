"use client";
import { Dialog } from "radix-ui";
import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

type Props = {
  title: string;
  locale: "ru" | "en";
  theme: "light" | "dark";
  label: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  busy?: boolean;
};
export function Sheet({
  title,
  theme,
  locale,
  label,
  onClose,
  children,
  wide,
  busy,
}: Props) {
  const close = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (content.current) content.current.scrollTop = 0;
    close.current?.focus({ preventScroll: true });
  }, [title]);
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay
          className="enix-shade"
          data-concept="carbon"
          data-theme={theme}
          lang={locale}
        >
          <Dialog.Content
            className={"enix-sheet" + (wide ? " wide" : "")}
            aria-describedby={undefined}
            ref={content}
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              trigger.current = document.activeElement as HTMLElement;
              close.current?.focus({ preventScroll: true });
            }}
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              if (trigger.current?.isConnected) trigger.current.focus();
            }}
          >
            <div className="sheet-head">
              <Dialog.Title>{title}</Dialog.Title>
              <Dialog.Close ref={close} aria-label={label} disabled={busy}>
                <X size={21} />
              </Dialog.Close>
            </div>
            <div className="sheet-body">{children}</div>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
