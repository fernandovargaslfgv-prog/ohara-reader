import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";

export const Label = ({ children }: { children: ReactNode }) => <h2 className="st-label">{children}</h2>;
export const Card = ({ children }: { children: ReactNode }) => <div className="st-card">{children}</div>;
export const Scope = ({ kind, children }: { kind: "device" | "user" | "server"; children: ReactNode }) => <p className={"st-scope st-scope--" + kind}>{children}</p>;

export function Row({ title, detail, value, icon, onClick, href }: { title: string; detail?: string; value?: ReactNode; icon?: ReactNode; onClick?: () => void; href?: string }) {
  const body = <>
    {icon && <i className="st-icon">{icon}</i>}
    <span className="st-text">{title}{detail && <small>{detail}</small>}</span>
    {value !== undefined && <span className="st-value">{value}</span>}
    {(onClick || href) && <ChevronRight size={17} />}
  </>;
  if (href) return <a className="st-row" href={href}>{body}</a>;
  return onClick ? <button type="button" className="st-row" onClick={onClick}>{body}</button> : <div className="st-row">{body}</div>;
}
export function Switch({ title, checked, onChange }: { title: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <button type="button" role="switch" aria-checked={checked} className="st-row" onClick={() => onChange(!checked)}>
    <span className="st-text">{title}</span><i className="st-switch" />
  </button>;
}
export function Segments({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (value: string) => void }) {
  return <div className="st-segments" role="group" aria-label={label}>
    {options.map(([id, name]) => <button type="button" key={id} aria-pressed={value === id} onClick={() => onChange(id)}>{name}</button>)}
  </div>;
}
export function Select({ title, value, options, onChange }: { title: string; value: string; options: [string, string][]; onChange: (value: string) => void }) {
  return <label className="st-row"><span className="st-text">{title}</span>
    <select value={value} onChange={(event) => onChange(event.target.value)}>{options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
  </label>;
}
