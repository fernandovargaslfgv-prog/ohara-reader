import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from "react";

type Variant = "primary" | "secondary" | "ghost" | "destructive";
type Size = "sm" | "md" | "lg";
type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
};

const variants: Record<Variant, string> = {
  primary: "border border-ohara-600 bg-ohara-600 text-white shadow-[0_8px_24px_rgba(217,28,59,.18)] hover:border-ohara-500 hover:bg-ohara-500",
  secondary: "border border-white/10 bg-white/[.045] text-zinc-100 hover:border-white/20 hover:bg-white/[.08]",
  ghost: "border border-transparent bg-transparent text-zinc-300 hover:bg-white/[.06] hover:text-white",
  destructive: "border border-rose-500/25 bg-rose-500/10 text-rose-200 hover:border-rose-500/45 hover:bg-rose-500/15",
};
const sizes: Record<Size, string> = {
  sm: "min-h-12 gap-2 px-4 text-sm",
  md: "min-h-12 gap-2.5 px-5 text-sm",
  lg: "min-h-14 gap-3 px-6 text-base",
};

export function Button({ variant = "secondary", size = "md", loading = false, leadingIcon, trailingIcon, className = "", children, disabled, type = "button", ...props }: Props) {
  return <button {...props} type={type} disabled={disabled || loading} aria-busy={loading || undefined} className={`or-button or-button--${variant} inline-flex items-center justify-center font-semibold tracking-[-.01em] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ohara-400 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950 disabled:pointer-events-none disabled:opacity-45 active:translate-y-px ${variants[variant]} ${sizes[size]} ${className}`}>
    {loading ? <span aria-hidden="true" className="or-spinner"/> : leadingIcon}
    {children}
    {!loading && trailingIcon}
  </button>;
}


type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  variant?: Variant;
  size?: Size;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
};
export function ButtonLink({ variant = "secondary", size = "md", leadingIcon, trailingIcon, className = "", children, ...props }: LinkProps) {
  return <a {...props} className={`or-button or-button--${variant} inline-flex items-center justify-center font-semibold tracking-[-.01em] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ohara-400 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950 active:translate-y-px ${variants[variant]} ${sizes[size]} ${className}`}>
    {leadingIcon}{children}{trailingIcon}
  </a>;
}

export function IconButton({ label, className = "", children, size = "md", ...props }: Omit<Props, "variant" | "children"> & { label: string; children: ReactNode }) {
  return <button {...props} type={props.type || "button"} aria-label={label} data-size={size} title={props.title || label} className={`or-icon-button inline-grid shrink-0 place-items-center border border-transparent bg-transparent text-zinc-300 transition-colors hover:border-white/10 hover:bg-white/[.06] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ohara-400 disabled:opacity-40 size-12 ${className}`}>{children}</button>;
}
