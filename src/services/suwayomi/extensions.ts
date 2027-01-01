import { tr } from '@/i18n';
import type { SuwayomiClient } from "./client";
export type Source = {
  id: string;
  lang: string;
  name: string;
  isConfigurable: boolean;
  isNsfw?: boolean;
};
export type Extension = {
  pkgName: string;
  name: string;
  lang: string;
  versionName: string;
  apkUrl?: string;
  isInstalled: boolean;
  hasUpdate: boolean;
  isObsolete: boolean;
  iconUrl: string;
  source?: { nodes: Source[] };
};
export type Store = { name: string; indexUrl: string; isLegacy: boolean };
export type Preference = {
  __typename: string;
  title: string;
  summary: string;
  visible: boolean;
  enabled: boolean;
  entries?: string[];
  entryValues?: string[];
  flag?: boolean;
  value?: string;
  selection?: string[];
};
/** "es" → "español". Sources also use codes that are not languages. */
export function languageName(code: string, locale: string) {
  if (code === "all") return tr("Varios idiomas", "Several languages");
  if (code === "localsourcelang") return tr("En el servidor", "On the server");
  try {
    const name = new Intl.DisplayNames([locale], { type: "language" }).of(code);
    if (name) return name[0].toLocaleUpperCase(locale) + name.slice(1);
  } catch {
    /* unknown code */
  }
  return code.toUpperCase();
}
/** Accepts what people really paste: add-repo links and GitHub file pages. */
export function storeUrl(input: string) {
  let value = input.trim();
  if (/^(tachiyomi|mihon|aniyomi):\/\/add-repo/i.test(value))
    value = new URLSearchParams(value.split("?")[1]).get("url") || "";
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(value) ? value : "https://" + value);
  } catch {
    throw Error(tr("Esa dirección no es válida", "That address is not valid"));
  }
  url.protocol = "https:";
  if (url.hostname === "github.com")
    url.pathname = url.pathname.replace(/^(\/[^/]+\/[^/]+)\/blob\//, "$1/raw/");
  // This address was retired; the same repository now publishes index.pb.
  if (/\/keiyoushi\/extensions\/(raw\/)?repo\/index(\.min)?\.json$/i.test(url.pathname))
    return "https://github.com/keiyoushi/extensions/raw/repo/index.pb";
  if (!/\.(json|pb)$/i.test(url.pathname))
    throw Error(
      tr(
        "Falta el archivo del repositorio: la dirección debe acabar en index.pb o index.json",
        "The repository file is missing: the address must end in index.pb or index.json",
      ),
    );
  url.search = url.hash = "";
  return url.toString();
}
export type Operation = "install" | "update" | "uninstall";
const fields =
  "pkgName name lang versionName apkUrl hasUpdate isInstalled isObsolete iconUrl";
const installedFields = fields + " source{nodes{id name lang isConfigurable isNsfw}}";
const catalogFlights = new WeakMap<SuwayomiClient, Promise<unknown>>();
export function refresh(client: SuwayomiClient) {
  let flight = catalogFlights.get(client);
  if (!flight) {
    flight = client
      .extensions("refresh")
      .finally(() => catalogFlights.delete(client));
    catalogFlights.set(client, flight);
  }
  return flight;
}
export function candidate(e: Extension) {
  const ver = e.apkUrl?.match(/-v(\d+(?:\.\d+)+)\.apk(?:[?#]|$)/i)?.[1];
  return e.hasUpdate && ver !== e.versionName ? ver : undefined;
}
export function reason(e: unknown) {
  const msg = (e instanceof Error ? e.message : String(e)).split(/[\r\n]/)[0];
  return msg
    .replace(/^Exception while fetching data \(.*?\) : /, "")
    .slice(0, 200);
}
export async function list<T extends Extension | Store>(
  client: SuwayomiClient,
  kind: "installed" | "catalog" | "stores",
  signal?: AbortSignal,
) {
  const store = kind === "stores",
    installed = kind === "installed";
  const query =
    "query OharaSources($offset:Int!){items:" +
    (store ? "extensionStores" : "extensions") +
    "(offset:$offset,first:400" +
    (installed ? ",filter:{isInstalled:{equalTo:true}}" : "") +
    "){totalCount nodes{" +
    (store ? "name indexUrl isLegacy" : installed ? installedFields : fields) +
    "}}}";
  const rows: T[] = [];
  for (;;) {
    signal?.throwIfAborted();
    const { items } = await client.graphql<{
      items: { totalCount: number; nodes: T[] };
    }>(query, { offset: rows.length });
    signal?.throwIfAborted();
    rows.push(...items.nodes);
    if (rows.length >= items.totalCount) return rows;
    if (!items.nodes.length) throw Error(tr('Catálogo incompleto','Incomplete catalog'));
  }
}
async function confirmed(
  client: SuwayomiClient,
  op: Operation,
  ext: Extension,
  refetched: boolean,
) {
  for (const delay of [0, 450, 1200]) {
    if (delay) await new Promise((r) => setTimeout(r, delay));
    const { extensions } = await client.graphql<{
      extensions: { nodes: Extension[] };
    }>(
      "query VerifyExtension($pkg:String!){extensions(filter:{pkgName:{equalTo:$pkg}}){nodes{" +
        installedFields +
        "}}}",
      { pkg: ext.pkgName },
    );
    const current = extensions.nodes.find(
      (item) => item.pkgName === ext.pkgName,
    );
    const ok =
      op === "uninstall"
        ? !current?.isInstalled
        : !!current?.isInstalled &&
          (op === "install" ||
            (!current.hasUpdate &&
              (refetched || current.versionName !== ext.versionName)));
    if (ok) return { current };
  }
}
/**
 * Runs the operation and checks it on the server. Suwayomi can lose the update
 * details of an extension ("Refetch the extensions"), and then every attempt
 * fails until the catalog is read again: `refetch` does that before one retry.
 */
export async function operate(
  client: SuwayomiClient,
  op: Operation,
  ext: Extension,
  refetch: () => Promise<unknown> = () => refresh(client),
) {
  let failure: unknown;
  for (const again of op === "uninstall" ? [false] : [false, true]) {
    if (again) await refetch();
    failure = undefined;
    try {
      await client.extensions(op, { packageName: ext.pkgName });
    } catch (e) {
      failure = e;
      if (/permiso|autentica|permission/i.test(reason(e))) throw e;
    }
    const result = await confirmed(client, op, ext, again);
    if (result) return result.current;
  }
  if (/Refetch the extensions/i.test(reason(failure || "")))
    throw Error(
      tr(
        "Ya no está en ninguno de tus repositorios",
        "No longer in any of your repositories",
      ),
    );
  throw (
    failure ||
    Error(
      tr(
        "Suwayomi no confirmó el cambio",
        "Suwayomi did not confirm the change",
      ),
    )
  );
}
export const preferenceFields = {
  CheckBoxPreference: "checkBoxState",
  SwitchPreference: "switchState",
  EditTextPreference: "editTextState",
  ListPreference: "listState",
  MultiSelectListPreference: "multiSelectState",
} as Record<string, string>;
const fragments = Object.entries(preferenceFields)
  .map(
    ([type, key]) =>
      "... on " +
      type +
      " { title summary visible enabled " +
      (key === "multiSelectState"
        ? "selection"
        : key === "listState" || key === "editTextState"
          ? "value"
          : "flag") +
      ":currentValue " +
      (type.includes("List") ? "entries entryValues" : "") +
      " }",
  )
  .join(" ");
export async function preferences(client: SuwayomiClient, id: string) {
  const result = await client.graphql<{
    source: { preferences: Preference[] };
  }>(
    "query OharaPreferences($id:LongString!){source(id:$id){preferences{__typename " +
      fragments +
      "}}}",
    { id },
  );
  return result.source.preferences;
}
