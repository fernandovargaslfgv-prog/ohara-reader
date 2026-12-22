import type { AnchorHTMLAttributes, PropsWithChildren } from "react";

type RouterLinkProps = PropsWithChildren<AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }>;

/** Transitional link adapter: preserves hrefs while the Vite route table is migrated. */
export default function RouterLink({ href, children, ...props }: RouterLinkProps) {
  return <a href={href} {...props}>{children}</a>;
}
