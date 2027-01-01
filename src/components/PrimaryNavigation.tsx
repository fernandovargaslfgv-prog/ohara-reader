import { Compass, Download, EyeOff, House, RefreshCw, Search, Settings } from "lucide-react";
import { useEffect, useState } from "react";
import { useI18n } from "@/i18n";
import { incognito, onIncognito, setIncognito } from "@/services/incognito";

export type Section = "home" | "featured" | "explore" | "creators" | "library" | "updates" | "downloads" | "settings";
const links = [
  { id: "home", href: "/?view=home", es: "Inicio", en: "Home", icon: House },
  { id: "explore", href: "/?view=explore", es: "Explorar", en: "Explore", icon: Compass },
  { id: "updates", href: "/?view=updates", es: "Novedades", en: "Updates", icon: RefreshCw },
  { id: "downloads", href: "/offline", es: "Descargas", en: "Downloads", icon: Download },
] as const;

export function DesktopRail({ section }: { section: Section }) {
  const { t, locale } = useI18n();
  const [hidden, setHidden] = useState(incognito);
  useEffect(() => onIncognito(() => setHidden(incognito())), []);
  return <header className="or-site-header">
    <div className="or-site-header__inner">
      <a href="/?view=home" className="or-site-brand" aria-label="Ohara Reader">
        <img className="or-site-logo" src="/ohara-logo.svg" alt="" width="32" height="32"/>
        <span className="or-site-brand__name">OHARA<span>READER</span></span>
      </a>
      <nav className="or-main-nav" aria-label={t("nav.main")}>
        {links.map(({ id, href, es, en, icon: Icon }) => <a key={id} href={href} aria-current={section === id ? "page" : undefined} className={section === id ? "is-active" : ""}><Icon size={17}/><span>{locale === "es" ? es : en}</span></a>)}
      </nav>
      <div className="or-header-actions">
        {hidden && <button type="button" className="incognito-chip" onClick={() => setIncognito(false)} aria-label={locale === "es" ? "Salir de incógnito" : "Leave incognito"}><EyeOff size={16}/>{locale === "es" ? "Incógnito" : "Incognito"}</button>}
        <a className="or-header-search" href="/?view=explore&focus=search" aria-label={t("nav.search")}><Search size={19}/><span>{locale === "es" ? "Buscar manga" : "Search manga"}</span><kbd>⌕</kbd></a>
        <a className={"or-settings-link " + (section === "settings" ? "is-active" : "")} href="/settings" aria-label={t("nav.settings")} title={t("nav.settings")}><Settings size={19}/><span>{locale === "es" ? "Ajustes" : "Settings"}</span></a>
      </div>
    </div>
  </header>;
}

export function MobileNavigation({ section }: { section: Section }) {
  const { locale, t } = useI18n();
  return <nav className="or-mobile-tabs" aria-label={t("nav.main")}>
    {links.map(({ id, href, es, en, icon: Icon }) => <a key={id} href={href} aria-label={id === "updates" ? (locale === "es" ? "Novedades" : "Updates") : undefined} aria-current={section === id ? "page" : undefined} className={section === id ? "is-active" : ""}><Icon size={20} strokeWidth={section === id ? 2.4 : 1.8}/><span>{id === "updates" && locale === "es" ? "Novedades" : locale === "es" ? es : en}</span></a>)}
  </nav>;
}
