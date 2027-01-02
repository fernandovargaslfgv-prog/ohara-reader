import { tr } from '@/i18n';
import {
  useCallback,
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useDeferredValue,
} from "react";
import {
  Check,
  ChevronDown,
  Compass,
  Database,
  EllipsisVertical,
  Filter,
  Layers,
  LoaderCircle,
  Plus,
  Puzzle,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import SuwayomiImage from "./SuwayomiImage";
import RetiredSources from "./RetiredSources";
import SourceWorks from "./SourceWorks";
import { forget } from "@/services/suwayomi/retired";
import { useI18n } from "@/i18n";
import {
  loadSuwayomiServers,
  type SuwayomiServer,
} from "@/services/suwayomi/servers";
import { SuwayomiClient, showAdultSources } from "@/services/suwayomi/client";
import { cached, remember } from "@/services/suwayomi/deviceCache";
import {
  candidate,
  languageName,
  storeUrl,
  list,
  operate,
  preferences,
  preferenceFields,
  reason,
  refresh,
  type Extension,
  type Operation,
  type Preference,
  type Store,
} from "@/services/suwayomi/extensions";
import "./sources.css";

type Task = {
  state: "pending" | "processing" | "done" | "error";
  detail?: string;
};
type Tab = "extensions" | "stores" | "settings";
const languages = (e: Extension) => [
  ...new Set(
    e.source?.nodes.map((s) => s.lang).filter(Boolean).length
      ? e.source.nodes.map((s) => s.lang)
      : [e.lang],
  ),
];
const order = (a: Extension, b: Extension) =>
  Number(b.hasUpdate) - Number(a.hasUpdate) || a.name.localeCompare(b.name);
const rank = (e: Extension, locale: string) =>
  e.lang === locale ? 0 : e.lang === "all" ? 1 : 2;
const running = (task?: Task) =>
  task?.state === "processing" || task?.state === "pending";

/** Used from Settings, where there is no catalog on screen to switch. */
function openSource(id: string) {
  history.pushState(
    null,
    "",
    "/?view=explore&sourceId=" + encodeURIComponent(id),
  );
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export default function SuwayomiExtensionsSettings({
  onChanged,
  onExplore = openSource,
}: {
  onChanged?: () => void;
  onExplore?: (sourceId: string) => void;
}) {
  const servers = useMemo(loadSuwayomiServers, []);
  const [id, select] = useState(servers[0]?.id);
  const server = servers.find((s) => s.id === id);
  if (!server) return <p>{tr('Configura Suwayomi en Ajustes.','Set up Suwayomi in Settings.')}</p>;
  return (
    <>
      {servers.length > 1 && (
        <select
          aria-label="Servidor"
          value={id}
          onChange={(e) => select(e.target.value)}
        >
          {servers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      )}
      <Manager
        key={server.url}
        server={server}
        onChanged={onChanged}
        onExplore={onExplore}
      />
    </>
  );
}
function Manager({
  server,
  onChanged,
  onExplore,
}: {
  server: SuwayomiServer;
  onChanged?: () => void;
  onExplore: (sourceId: string) => void;
}) {
  const client = useMemo(() => new SuwayomiClient(server), [server]);
  const { locale } = useI18n();
  const t = (a: string, b: string) => (locale === "es" ? a : b);
  const [tab, setTab] = useState<Tab>("extensions");
  const [filter, setFilter] = useState("installed");
  const [search, setSearch] = useState(""),
    query = useDeferredValue(search.trim().toLowerCase());
  const [lang, setLang] = useState("");
  const [installed, setInstalled] = useState<Extension[]>([]);
  const [catalog, setCatalog] = useState<Extension[] | null>(null);
  const [profileID, setProfileID] = useState<number>();
  const fresh = useRef(false);
  const catalogAbort = useRef<AbortController | null>(null);
  const [stores, setStores] = useState<Store[]>([]);
  const [url, setUrl] = useState("");
  const [access, setAccess] = useState<string[]>([]);
  const [tasks, setTasks] = useState<Record<string, Task>>({});
  const [notice, setNotice] = useState(""),
    [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [menu, setMenu] = useState<Extension | null>(null);
  const [confirm, ask] = useState<Extension | Store | null>(null);
  const [selected, select] = useState("");
  const [hidden, setHidden] = useState<Extension | null>(null);
  const [saving, setSaving] = useState(false);
  const [prefs, setPrefs] = useState<Preference[] | null>(null);
  const [reading, setReading] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [retry, retryRead] = useState(0);
  const initial = useRef(true),
    epoch = useRef(0),
    queue = useRef(Promise.resolve()),
    locks = useRef(new Set<string>());
  const key =
    "sources.2:" +
    JSON.stringify([server.url, localStorage.getItem("ohara.offline.owner")]);
  const can = (k: string) => access.includes("ADMIN") || access.includes(k);
  const updates = useMemo(
    () => installed.filter((e) => e.hasUpdate),
    [installed],
  );
  const sources = useMemo(
    () =>
      installed
        .flatMap((e) => e.source?.nodes || [])
        .filter((s) => s.isConfigurable)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [installed],
  );
  const source =
    sources.find((s) => s.id === selected) ||
    sources.find((s) => s.lang === locale) ||
    sources[0];
  const all = filter === "available" ? catalog : installed;
  const installedIDs = useMemo(
    () => new Set(installed.map((x) => x.pkgName)),
    [installed],
  );
  const langs = useMemo(
    () =>
      [...new Set([...(all?.flatMap(languages) || []), ...(lang ? [lang] : [])])]
        .map((code) => ({ code, name: languageName(code, locale) }))
        .sort(
          (a, b) =>
            Number(b.code === locale) - Number(a.code === locale) ||
            a.name.localeCompare(b.name),
        ),
    [all, lang, locale],
  );
  const visible = useMemo(
    () =>
      (filter === "updates" ? updates : all || []).filter(
        (e) =>
          (filter !== "available" ||
            (!e.isInstalled && !installedIDs.has(e.pkgName))) &&
          (!lang || languages(e).includes(lang)) &&
          e.name.toLowerCase().includes(query),
      )
        // Available: your language first, then the multilingual ones.
        .sort((a, b) =>
          filter === "available"
            ? rank(a, locale) - rank(b, locale) || order(a, b)
            : 0,
        ),
    [all, updates, lang, query, filter, installedIDs, locale],
  );

  async function sync(full = false) {
    const n = ++epoch.current;
    try {
      const [profile, rows, repo] = await Promise.all([
        client.userProfile(),
        list<Extension>(client, "installed"),
        list<Store>(client, "stores").catch((e) => {
          if (full) throw e;
          return null;
        }),
      ]);
      if (epoch.current !== n) return;
      setProfileID(profile.user.id);
      setAccess([...profile.user.roles, ...profile.user.permissions]);
      initial.current = false;
      setInstalled(rows.sort(order));
      if (repo) setStores(repo);
      else if (
        profile.user.roles.includes("ADMIN") ||
        profile.user.permissions.includes("MANAGE_EXTENSION_STORES")
      )
        throw Error(
          t(
            "No se pudieron consultar los repositorios",
            "Could not read repositories",
          ),
        );
      void remember(key, rows);
      setLoading(false);
      if (full) {
        fresh.current = true;
        setCatalog(null);
      }
      setError("");
    } catch (e) {
      if (epoch.current === n) setError(reason(e));
      if (full) throw e;
    } finally {
      if (epoch.current === n) setLoading(false);
    }
  }
  useEffect(() => {
    let live = true;
    const n = epoch.current;
    void cached<Extension[]>(key).then((rows) => {
      if (live && rows && epoch.current === n + 1 && initial.current)
        setInstalled(rows);
    });
    const update = () => {
      if (!document.hidden && navigator.onLine && !locks.current.size)
        void sync();
    };
    void sync();
    const timer = setInterval(update, 90000);
    document.addEventListener("visibilitychange", update);
    window.addEventListener("online", update);
    return () => {
      live = false;
      epoch.current++;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("online", update);
    };
  }, [client]);
  useEffect(() => {
    if (
      tab !== "extensions" ||
      filter !== "available" ||
      profileID == null ||
      reloading
    ) {
      setReading(false);
      return;
    }
    const c = new AbortController();
    catalogAbort.current = c;
    const catalogKey = key + ":catalog:" + profileID;
    const bypass = fresh.current;
    setReading(true);
    void (async () => {
      if (!bypass && !catalog) {
        const snapshot = await cached<Extension[]>(catalogKey, 3600000);
        if (snapshot && !c.signal.aborted) {
          setCatalog(snapshot);
          setReading(false);
        }
      }
      let rows = await list<Extension>(client, "catalog", c.signal);
      if (!rows.length && stores.length) {
        await refresh(client);
        rows = await list<Extension>(client, "catalog", c.signal);
      }
      if (!c.signal.aborted) {
        fresh.current = false;
        setCatalog(rows.sort(order));
        void remember(
          catalogKey,
          rows.map(({ apkUrl, ...row }) => row),
        );
      }
    })()
      .catch((e) => {
        if (!c.signal.aborted) setError(reason(e));
      })
      .finally(() => {
        if (!c.signal.aborted) setReading(false);
      });
    return () => c.abort();
  }, [client, tab, filter, profileID, reloading, stores.length, retry]);
  useEffect(() => {
    if (tab !== "settings" || !source) return;
    let active = true;
    setPrefs(null);
    setNotice("");
    void preferences(client, source.id)
      .then((p) => {
        if (active) setPrefs(p);
      })
      .catch((e) => {
        if (active) {
          setPrefs([]);
          setError(reason(e));
        }
      });
    return () => {
      active = false;
    };
  }, [client, tab, source?.id, retry]);
  async function changePref(i: number, value: string | boolean | string[]) {
    if (!prefs || !source || saving || locks.current.size) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await client.action("source.preference", {
        source: source.id,
        change: { position: i, [preferenceFields[prefs[i].__typename]]: value },
      });
      const fresh = await preferences(client, source.id);
      setPrefs(fresh);
      const got = fresh[i]?.flag ?? fresh[i]?.selection ?? fresh[i]?.value;
      const normalize = (v: unknown) =>
        JSON.stringify(Array.isArray(v) ? [...v].sort() : v);
      if (normalize(value) !== normalize(got))
        throw Error(t("Cambio sin confirmar", "Change not confirmed"));
      setNotice(t("Ajuste guardado", "Preference saved"));
    } catch (e) {
      setError(reason(e));
    } finally {
      setSaving(false);
    }
  }
  const schedule = useCallback(
    (op: Operation, items: Extension[]) => {
      const work = items.filter((e) => !locks.current.has(e.pkgName));
      if (!work.length) return;
      epoch.current++;
      catalogAbort.current?.abort();
      setReading(false);
      fresh.current = true;
      setLoading(false);
      setNotice("");
      setError("");
      for (const e of work) locks.current.add(e.pkgName);
      setTasks((old) => ({
        ...old,
        ...Object.fromEntries(
          work.map((e) => [e.pkgName, { state: "pending" }]),
        ),
      }));
      queue.current = queue.current.then(async () => {
        let ok = 0;
        // One catalog read is enough for the whole batch.
        let refetched: Promise<unknown> | undefined;
        const refetch = () => (refetched ??= refresh(client));
        for (const e of work) {
          const id = e.pkgName;
          const mark = (task: Task) =>
            setTasks((old) => ({ ...old, [id]: task }));
          mark({ state: "processing" });
          try {
            const current = await operate(client, op, e, refetch);
            setInstalled((rows) => {
              const next = rows.filter((x) => x.pkgName !== id);
              if (current?.isInstalled) next.push(current);
              return next.sort(order);
            });
            setCatalog(
              (rows) =>
                rows?.map((x) =>
                  x.pkgName === id
                    ? current || { ...x, isInstalled: false }
                    : x,
                ) ?? null,
            );
            if (op === "uninstall") {
              const gone = new Set(e.source?.nodes.map((s) => String(s.id)));
              forget(server.url, (x) => gone.has(x));
            }
            mark({ state: "done" });
            ok++;
            onChanged?.();
          } catch (err) {
            mark({ state: "error", detail: reason(err) });
          } finally {
            locks.current.delete(id);
          }
        }
        setNotice(
          work.length === 1 && ok
            ? work[0].name +
                t(" · Operación confirmada", " · Operation confirmed")
            : ok +
                " / " +
                work.length +
                t(" operaciones confirmadas", " confirmed operations"),
        );
        if (!locks.current.size) void sync();
      });
    },
    [client, onChanged, locale, server.url],
  );
  async function repository(
    action: "refresh" | "addStore" | "removeStore",
    indexUrl = "",
  ) {
    if (locks.current.size) return;
    epoch.current++;
    locks.current.add("store");
    setReloading(true);
    setError("");
    setNotice("");
    try {
      if (action !== "refresh") {
        const adding = action === "addStore";
        if (adding) indexUrl = storeUrl(indexUrl);
        const before = stores.length;
        try {
          await client.extensions(action, { indexUrl });
        } catch (e) {
          if (adding && /\b404\b/.test(reason(e)))
            throw Error(
              t(
                "Esa dirección ya no existe (404). Busca la actual en la página del repositorio.",
                "That address no longer exists (404). Look up the current one on the repository page.",
              ),
            );
          throw e;
        }
        const rows = await list<Store>(client, "stores");
        setStores(rows);
        // The server may save a slightly different address than the one sent.
        if (
          rows.some((r) => r.indexUrl === indexUrl) !== adding &&
          !(adding && rows.length > before)
        )
          throw Error(t("Repositorio sin confirmar", "Store not confirmed"));
        setUrl("");
      }
      await refresh(client);
      await sync(true);
      setNotice(t("Catálogo actualizado", "Catalog refreshed"));
    } catch (e) {
      setError(reason(e));
    } finally {
      locks.current.delete("store");
      setReloading(false);
    }
  }
  const busy = Object.values(tasks).some(running);
  const changeTab = (value: Tab) => {
    setTab(value);
    setNotice("");
  };
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (menu || confirm || hidden) dialog.current?.showModal();
    else dialog.current?.close();
  }, [menu, confirm, hidden]);
  const dismiss = () => {
    setMenu(null);
    ask(null);
    setHidden(null);
  };
  const explore = (e: Extension) => {
    const nodes = e.source?.nodes || [];
    const open = nodes.filter((s) => showAdultSources() || !s.isNsfw);
    if (open.length === 1) return onExplore(open[0].id);
    if (open.length) return setMenu(e);
    dismiss();
    if (nodes.length) setHidden(e);
    else
      setNotice(
        t("Esta extensión no tiene fuentes", "This extension has no sources"),
      );
  };
  const menuSources = (menu?.source?.nodes || [])
    .filter((s) => showAdultSources() || !s.isNsfw)
    .sort(
      (a, b) =>
        Number(b.lang === locale) - Number(a.lang === locale) ||
        a.lang.localeCompare(b.lang),
    );
  const goSettings = (e: Extension) => {
    const choices = e.source?.nodes.filter((s) => s.isConfigurable) || [];
    select((choices.find((s) => s.lang === locale) || choices[0])?.id || "");
    dismiss();
    changeTab("settings");
  };
  return (
    <section className="oh-sources">
      <div className="os-title">
        <h2>{t("Fuentes", "Sources")} (Suwayomi)</h2>
        <p>
          {t(
            "Gestiona extensiones, repositorios y actualizaciones.",
            "Manage extensions, repositories and updates.",
          )}
        </p>
      </div>
      <div className="os-tabs">
        {(
          [
            ["extensions", Puzzle, t("Extensiones", "Extensions")],
            ["stores", Database, t("Repositorios", "Repositories")],
            ["settings", SlidersHorizontal, t("Ajustes", "Settings")],
          ] as const
        ).map(([v, Icon, label]) => (
          <button key={v} aria-pressed={tab === v} onClick={() => changeTab(v)}>
            <Icon />
            {label}
          </button>
        ))}
      </div>
      {tab === "extensions" && (
        <RetiredSources
          client={client}
          server={server.url}
          installed={installed}
          onUninstall={can("UNINSTALL_EXTENSIONS") ? ask : undefined}
          onChanged={onChanged}
        />
      )}
      {tab === "extensions" && (
        <>
          <div className="os-tools">
            <label>
              <Search />
              <input
                type="search"
                placeholder={t("Buscar extensión…", "Search extensions…")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <label>
              <Filter />
              <select
                aria-label={t("Idioma", "Language")}
                value={lang}
                onChange={(e) => setLang(e.target.value)}
              >
                <option value="">
                  {t("Todos los idiomas", "All languages")}
                </option>
                {langs.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.name}
                  </option>
                ))}
              </select>
              <ChevronDown />
            </label>
          </div>
          <div className="os-overview">
            <Layers />
            <div>
              <strong>{installed.length}</strong> {t("instaladas", "installed")}
              <small>
                {updates.length} {t("actualizaciones", "updates")}
              </small>
            </div>
            {can("INSTALL_EXTENSIONS") && updates.length > 0 ? (
              <button
                className="os-red"
                disabled={busy || reloading || saving}
                onClick={() => schedule("update", updates)}
              >
                <RefreshCw className={busy ? "animate-spin" : ""} />
                {t("Actualizar todo", "Update all")} ({updates.length})
              </button>
            ) : !updates.length && !loading ? (
              <Check className="os-current" />
            ) : null}
          </div>
          <div className="os-filter">
            {[
              ["installed", t("Instaladas", "Installed")],
              ["available", t("Disponibles", "Available")],
              ["updates", t("Actualizaciones", "Updates")],
            ].map(([v, label]) => (
              <button
                key={v}
                aria-pressed={filter === v}
                onClick={() => setFilter(v)}
              >
                {label}
              </button>
            ))}
            <button
              aria-label={t("Actualizar catálogo", "Reload catalog")}
              disabled={busy || reloading || saving}
              onClick={() => repository("refresh")}
            >
              <RefreshCw className={reloading ? "animate-spin" : ""} />
            </button>
          </div>
        </>
      )}
      {tab !== "settings" && (
        <div className="os-warning">
          <ShieldCheck />
          {t(
            "Código de terceros. Instala solo desde repositorios de confianza.",
            "Third-party code. Only install from trusted repositories.",
          )}
        </div>
      )}
      {(loading ||
        reloading ||
        saving ||
        (filter === "available" && reading && tab === "extensions")) && (
        <p role="status">
          <LoaderCircle className="animate-spin" />
          {saving
            ? t("Guardando…", "Saving…")
            : reloading
              ? t("Actualizando catálogo…", "Refreshing catalog…")
              : t("Consultando Suwayomi…", "Checking Suwayomi…")}
        </p>
      )}
      {error && (
        <p role="alert">
          {error}
          <button
            onClick={() => {
              retryRead((v) => v + 1);
              setCatalog(null);
              void sync(true).catch(() => {});
            }}
          >
            {t("Reintentar", "Retry")}
          </button>
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {Object.entries(tasks)
        .filter(([, v]) => v.state === "error")
        .map(([id, v]) => (
          <p role="alert" key={id}>
            {installed.find((x) => x.pkgName === id)?.name ||
              catalog?.find((x) => x.pkgName === id)?.name}{" "}
            · {v.detail}
            <button
              aria-label={tr('Cerrar','Close')}
              onClick={() =>
                setTasks((old) => {
                  const next = { ...old };
                  delete next[id];
                  return next;
                })
              }
            >
              <X />
            </button>
          </p>
        ))}
      {tab === "extensions" && (
        <>
          {!loading &&
            !error &&
            !visible.length &&
            (filter !== "available" || catalog) && (
              <div className="os-empty">
                <p>
                  {filter === "updates" && !updates.length
                    ? t("Todo está al día", "Everything is up to date")
                    : filter === "available" && !stores.length
                      ? t(
                          "Añade un repositorio para ver extensiones.",
                          "Add a repository to see extensions.",
                        )
                      : filter === "installed" && !installed.length
                        ? t(
                            "No hay ninguna extensión instalada.",
                            "No extensions installed.",
                          )
                        : t("Sin resultados", "No results")}
                </p>
                {!stores.length && filter !== "updates" ? (
                  <button className="os-red" onClick={() => changeTab("stores")}>
                    {t("Añadir repositorio", "Add a repository")}
                  </button>
                ) : filter === "installed" && !installed.length ? (
                  <button
                    className="os-red"
                    onClick={() => setFilter("available")}
                  >
                    {t("Ver disponibles", "See available")}
                  </button>
                ) : null}
              </div>
            )}
          <Rows
            items={visible}
            client={client}
            tasks={tasks}
            locale={locale}
            manage={setMenu}
            explore={explore}
            install={can("INSTALL_EXTENSIONS")}
            locked={reloading || saving}
            run={schedule}
          />
        </>
      )}
      {tab === "stores" && (
        <>
          <h3>
            {t("Repositorios", "Repositories")} · {stores.length}
          </h3>
          {can("MANAGE_EXTENSION_STORES") ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void repository("addStore", url.trim());
              }}
            >
              <input
                aria-label="URL"
                type="text"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                required
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://…/index.pb"
              />
              <button className="os-red" disabled={busy || reloading || saving}>
                <Plus />
                {t("Añadir", "Add")}
              </button>
            </form>
          ) : (
            <p>
              {t(
                "Sin permiso para gestionar repositorios.",
                "You cannot manage repositories.",
              )}
            </p>
          )}
          {stores.map((r) => (
            <div className="os-store" key={r.indexUrl}>
              <Database />
              <div>
                {r.name || r.indexUrl}
                <small>{r.indexUrl}</small>
              </div>
              {can("MANAGE_EXTENSION_STORES") && (
                <button
                  aria-label={t("Eliminar repositorio", "Remove repository")}
                  disabled={busy || reloading || saving}
                  onClick={() => ask(r)}
                >
                  <Trash2 />
                </button>
              )}
            </div>
          ))}
          <button
            className="os-outline"
            disabled={busy || reloading || saving}
            onClick={() => repository("refresh")}
          >
            <RefreshCw />
            {t("Actualizar repositorios", "Refresh repositories")}
          </button>
        </>
      )}
      {tab === "settings" && (
        <>
          <h3>{t("Preferencias de la fuente", "Source preferences")}</h3>
          {!source ? (
            <p>
              {t(
                "No hay fuentes configurables instaladas.",
                "No configurable sources installed.",
              )}
            </p>
          ) : (
            <>
              <select
                aria-label={t("Fuente", "Source")}
                disabled={saving}
                value={source.id}
                onChange={(e) => select(e.target.value)}
              >
                {sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.lang.toUpperCase()}
                  </option>
                ))}
              </select>
              {!can("MANAGE_SOURCE_PREFERENCES") && (
                <p>{t("Solo lectura", "Read only")}</p>
              )}
              {!prefs ? (
                <LoaderCircle className="animate-spin" />
              ) : (
                prefs.map(
                  (pref, i) =>
                    pref.visible !== false && (
                      <PreferenceRow
                        key={source.id + i}
                        pref={pref}
                        locked={
                          saving ||
                          busy ||
                          reloading ||
                          !can("MANAGE_SOURCE_PREFERENCES")
                        }
                        save={(v) => changePref(i, v)}
                        es={locale === "es"}
                      />
                    ),
                )
              )}
            </>
          )}
        </>
      )}
      <dialog
        ref={dialog}
        onCancel={dismiss}
        onClick={(e) => {
          if (e.target === dialog.current) dismiss();
        }}
      >
        <div>
          <button className="os-close" aria-label={tr('Cerrar','Close')} onClick={dismiss}>
            <X />
          </button>
          {menu && (
            <>
              <h3>{menu.name}</h3>
              <p>
                {menu.lang.toUpperCase()} · v{menu.versionName}
              </p>
              {menuSources.length > 0 && (
                <div className="os-choices">
                  {menuSources.map((s) => (
                    <button
                      key={s.id}
                      onClick={() => {
                        dismiss();
                        onExplore(s.id);
                      }}
                    >
                      <Compass />
                      {t("Explorar", "Explore")}
                      {menuSources.length > 1 &&
                        " · " + languageName(s.lang, locale)}
                    </button>
                  ))}
                </div>
              )}
              {menu.source?.nodes.some((s) => s.isConfigurable) && (
                <button onClick={() => goSettings(menu)}>
                  <SlidersHorizontal />
                  {t("Ajustes de la fuente", "Source settings")}
                </button>
              )}
              {can("UNINSTALL_EXTENSIONS") && (
                <button
                  disabled={running(tasks[menu.pkgName]) || reloading || saving}
                  onClick={() => {
                    ask(menu);
                    setMenu(null);
                  }}
                >
                  <Trash2 />
                  {t("Desinstalar", "Uninstall")}
                </button>
              )}
            </>
          )}
          {hidden && (
            <>
              <h3>{hidden.name}</h3>
              <p>
                {t(
                  "Su repositorio la marca como fuente con contenido para adultos, y la app las oculta. Si las muestras, aparecerán todas en Explorar, en la búsqueda y en Novedades. Puedes cambiarlo en Ajustes.",
                  "Its repository marks it as a source with adult content, and the app hides those. If you show them, all of them will appear in Explore, search and Updates. You can change this in Settings.",
                )}
              </p>
              <button
                className="os-red"
                onClick={() => {
                  localStorage.setItem("ohara.preference.adult", "1");
                  const target = hidden;
                  dismiss();
                  explore(target);
                }}
              >
                {t("Mostrar y explorar", "Show and explore")}
              </button>
            </>
          )}
          {confirm && (
            <>
              <h3>{confirm.name}</h3>
              <p>
                {"pkgName" in confirm
                  ? t(
                      "Se retirará la extensión del servidor. Tus mangas y tu progreso se conservan.",
                      "Remove the extension from this server? Your library and progress are kept.",
                    )
                  : t(
                      "Las extensiones instaladas se conservan, pero dejarán de recibir actualizaciones desde este repositorio.",
                      "Installed extensions will no longer receive updates from this repository.",
                    )}
              </p>
              {"pkgName" in confirm && (
                <SourceWorks client={client} extension={confirm} />
              )}
              <button
                className="os-red"
                onClick={() => {
                  if ("pkgName" in confirm) schedule("uninstall", [confirm]);
                  else void repository("removeStore", confirm.indexUrl);
                  dismiss();
                }}
              >
                {t("Confirmar", "Confirm")}
              </button>
            </>
          )}
        </div>
      </dialog>
    </section>
  );
}
type RowsProps = {
  items: Extension[];
  tasks: Record<string, Task>;
  client: SuwayomiClient;
  locale: string;
  manage: (e: Extension) => void;
  explore: (e: Extension) => void;
  locked: boolean;
  install: boolean;
  run: (op: Operation, items: Extension[]) => void;
};
function Rows({ items, tasks, ...props }: RowsProps) {
  const box = useRef<HTMLDivElement>(null);
  const [start, set] = useState(0);
  const length = Math.ceil(innerHeight / 72) + 18;
  useLayoutEffect(() => {
    let frame = 0;
    function measure() {
      frame = 0;
      set(
        Math.max(
          0,
          Math.floor(-(box.current?.getBoundingClientRect().top || 0) / 72) - 8,
        ),
      );
    }
    function scroll() {
      if (!frame) frame = requestAnimationFrame(measure);
    }
    measure();
    window.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", scroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", scroll);
    };
  }, [items]);
  const offset = Math.min(start, Math.max(0, items.length - length));
  return (
    <div
      ref={box}
      style={{
        paddingTop: offset * 72,
        paddingBottom: Math.max(0, items.length - offset - length) * 72,
      }}
    >
      {items.slice(offset, offset + length).map((e) => (
        <Item key={e.pkgName} {...props} e={e} task={tasks[e.pkgName]} />
      ))}
    </div>
  );
}
const Item = memo(function Item({
  client,
  locale,
  install,
  manage,
  explore,
  e,
  run,
  task,
  locked,
}: Omit<RowsProps, "items" | "tasks"> & { e: Extension; task?: Task }) {
  const es = locale === "es";
  const next = candidate(e),
    langs = languages(e);
  return (
    <article>
      <SuwayomiImage
        client={client}
        path={e.iconUrl}
        alt=""
        className="os-icon"
      />
      <div className="os-label">
        <b title={e.name}>{e.name}</b>
        <small>
          <em>{langs.length > 2 ? "ALL" : langs.join(" · ").toUpperCase()}</em>{" "}
          v{e.versionName}
          {next && " → v" + next}
        </small>
      </div>
      {running(task) ? (
        <span className="os-working">
          <LoaderCircle className="animate-spin" />
          {task?.state === "pending"
            ? es
              ? "Pendiente"
              : "Queued"
            : es
              ? "Procesando"
              : "Working"}
        </span>
      ) : (e.hasUpdate || !e.isInstalled) && install ? (
        <button
          disabled={locked}
          className="os-red"
          onClick={() => run(e.isInstalled ? "update" : "install", [e])}
        >
          {e.isInstalled
            ? es
              ? "Actualizar"
              : "Update"
            : es
              ? "Instalar"
              : "Install"}
        </button>
      ) : e.isInstalled ? (
        <button className="os-explore" onClick={() => explore(e)}>
          <Compass />
          {es ? "Explorar" : "Explore"}
        </button>
      ) : (
        <span className="os-ok">{es ? "Disponible" : "Available"}</span>
      )}
      {e.isInstalled && (
        <button
          aria-label={(es ? "Gestionar " : "Manage ") + e.name}
          onClick={() => manage(e)}
        >
          <EllipsisVertical />
        </button>
      )}
    </article>
  );
});
function PreferenceRow({
  pref,
  locked,
  save,
  es,
}: {
  pref: Preference;
  locked: boolean;
  save: (v: string | string[] | boolean) => void;
  es: boolean;
}) {
  const [draft, setDraft] = useState(pref.value || "");
  useEffect(() => setDraft(pref.value || ""), [pref.value]);
  const disabled = locked || pref.enabled === false;
  const title = pref.title || pref.__typename;
  const options = pref.entryValues?.map((v, i) => (
    <option key={v} value={v}>
      {pref.entries?.[i] || v}
    </option>
  ));
  return (
    <div className="os-pref">
      <div>
        {title}
        {pref.summary &&
          pref.summary !== "%s" &&
          pref.__typename !== "EditTextPreference" && (
            <small>{pref.summary.replace("%s", pref.value || "")}</small>
          )}
      </div>
      {pref.__typename === "EditTextPreference" ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save(draft);
          }}
        >
          <input
            aria-label={title}
            type="password"
            autoComplete="off"
            disabled={disabled}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button className="os-red" disabled={disabled}>
            {es ? "Guardar" : "Save"}
          </button>
        </form>
      ) : pref.__typename === "ListPreference" ? (
        <select
          aria-label={title}
          disabled={disabled}
          value={pref.value ?? ""}
          onChange={(e) => save(e.target.value)}
        >
          {options}
        </select>
      ) : pref.__typename === "MultiSelectListPreference" ? (
        <select
          multiple
          aria-label={title}
          disabled={disabled}
          value={pref.selection || []}
          onChange={(e) =>
            save(Array.from(e.target.selectedOptions, (o) => o.value))
          }
        >
          {options}
        </select>
      ) : (
        <button
          role="switch"
          aria-label={title}
          aria-checked={!!pref.flag}
          disabled={disabled}
          onClick={() => save(!pref.flag)}
        >
          <i />
        </button>
      )}
    </div>
  );
}
