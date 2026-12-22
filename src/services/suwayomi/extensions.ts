import { tr } from '@/i18n';
import type { SuwayomiClient } from "./client";
export type Source = {
  id: string;
  lang: string;
  name: string;
  isConfigurable: boolean;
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
export type Operation = "install" | "update" | "uninstall";
const fields =
  "pkgName name lang versionName apkUrl hasUpdate isInstalled isObsolete iconUrl";
const installedFields = fields + " source{nodes{id name lang isConfigurable}}";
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
export async function operate(
  client: SuwayomiClient,
  op: Operation,
  ext: Extension,
) {
  let failure: unknown;
  try {
    await client.extensions(op, { packageName: ext.pkgName });
  } catch (e) {
    failure = e;
  }
  const expected = candidate(ext);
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
    if (
      op === "uninstall"
        ? !current?.isInstalled
        : current?.isInstalled &&
          (op === "install" ||
            (!current.hasUpdate &&
              (expected
                ? current.versionName === expected
                : current.versionName !== ext.versionName)))
    )
      return current;
  }
  throw failure || Error(tr('Suwayomi no confirmó el cambio','Suwayomi did not confirm the change'));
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
