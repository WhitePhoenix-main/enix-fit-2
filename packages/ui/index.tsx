import type { ComponentProps } from "react";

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
