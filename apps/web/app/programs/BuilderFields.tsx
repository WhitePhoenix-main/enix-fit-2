import { useId, type ComponentProps, type ReactNode } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { Field } from "@enix/ui";
import { builderText } from "@enix/i18n";

export type Text = typeof builderText.ru;
export type Feedback = (key: string) => string | undefined;

export function Input({
  error,
  ...props
}: ComponentProps<typeof Field> & { error?: string }) {
  const id = useId();
  return (
    <div className="pb-input">
      <Field
        {...props}
        aria-invalid={!!error}
        aria-describedby={error ? id : undefined}
      />
      {error && (
        <span id={id} className="pb-error">
          {error}
        </span>
      )}
    </div>
  );
}

export function IconButton({
  label,
  children,
  ...props
}: ComponentProps<"button"> & { label: string; children: ReactNode }) {
  return (
    <button
      type="button"
      className="pb-icon"
      aria-label={label}
      title={label}
      {...props}
    >
      {children}
    </button>
  );
}

export function Order({
  at,
  length,
  label,
  t,
  shift,
}: {
  at: number;
  length: number;
  label: string;
  t: Text;
  shift: (step: number) => void;
}) {
  if (length < 2) return null;
  return (
    <>
      <IconButton
        label={t.earlier + " · " + label}
        disabled={at === 0}
        onClick={() => shift(-1)}
      >
        <ChevronUp size={19} />
      </IconButton>
      <IconButton
        label={t.later + " · " + label}
        disabled={at === length - 1}
        onClick={() => shift(1)}
      >
        <ChevronDown size={19} />
      </IconButton>
    </>
  );
}

export function focusInvalid(root: HTMLElement | null) {
  const field = root?.querySelector<HTMLElement>('[aria-invalid="true"]');
  field?.focus({ preventScroll: true });
  field?.scrollIntoView({ block: "center" });
}
