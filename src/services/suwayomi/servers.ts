import { tr } from '@/i18n';
export type SuwayomiServer = { id: string; name: string; url: string };
const KEY = 'ohara-reader.suwayomi-servers.v1';
export function normalizeSuwayomiUrl(input: string): string {
  const url = new URL(input.trim());
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error(tr('URL de Suwayomi no válida','Invalid Suwayomi URL'));
  url.pathname = url.pathname.replace(/\/+$/, '').replace(/\/home$/i, '');
  return url.toString().replace(/\/$/, '');
}
export function loadSuwayomiServers(): SuwayomiServer[] {
  try { const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(parsed) ? parsed.filter((x): x is SuwayomiServer => typeof x?.id === 'string' && typeof x?.name === 'string' && typeof x?.url === 'string') : []; } catch { return []; }
}
export function saveSuwayomiServers(servers: SuwayomiServer[]) { localStorage.setItem(KEY, JSON.stringify(servers)); }
export function newSuwayomiServerId() { return crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`; }
