import type { ComponentProps } from "react";

export function Wordmark() {
  return (
    <>
      <svg width="35" height="32" viewBox="0 0 35 32" aria-hidden="true">
        <path
          fill="currentColor"
          d="M10 2h25l-4.8 7H5.2zm-1 10.5h20l-4.8 7h-20zm-3.8 10.5h25l-4.8 7h-25z"
        />
      </svg>
      <span>
        ENIX <em>FIT</em>
      </span>
    </>
  );
}

export function Segment<T extends string>({
  label,
  value,
  options,
  choose,
  disabled,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<readonly [T, string]>;
  choose: (next: T) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="segment" disabled={disabled}>
      <legend>{label}</legend>
      <div>
        {options.map(([id, text]) => (
          <button
            type="button"
            aria-pressed={id === value}
            onClick={() => choose(id)}
            key={id}
          >
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

type ButtonProps = ComponentProps<"button"> & {
  variant?: "primary" | "quiet" | "outline";
};
export function Button({
  variant = "primary",
  className = "",
  ...props
}: ButtonProps) {
  return (
    <button
      type="button"
      className={[
        "btn",
        variant === "outline" ? "outlined" : variant,
        className,
      ].join(" ")}
      {...props}
    />
  );
}

export function Panel({ className = "", ...props }: ComponentProps<"div">) {
  return <div className={"panel " + className} {...props} />;
}
export function Field({
  label,
  ...props
}: ComponentProps<"input"> & { label: string }) {
  return (
    <label className="field">
      {label}
      <input {...props} />
    </label>
  );
}
export function Notice({
  kind,
  children,
}: {
  kind: "empty" | "offline" | "loading" | "error";
  children: React.ReactNode;
}) {
  return (
    <div
      className={"notice " + kind}
      role={kind === "error" ? "alert" : "status"}
    >
      {children}
    </div>
  );
}
export { Sheet } from "./Sheet";
