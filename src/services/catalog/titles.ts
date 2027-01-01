import { cached, remember } from "@/services/suwayomi/deviceCache";

const WEEK = 7 * 86400000;
export const plain = (title: unknown) => String(title || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
/** Only the very same title counts: a colour edition or a spin-off is another work. */
export const sameTitle = (a: unknown, b: unknown) => plain(a) !== "" && plain(a) === plain(b);

type Media = { title: { romaji?: string | null; english?: string | null; native?: string | null }; synonyms?: string[] | null };
/** Every name of the one work that carries exactly this title; none when AniList does not know it. */
export function namesOf(found: Media[], title: string): string[] {
  for (const media of found) {
    const names = [media.title.romaji, media.title.english, media.title.native, ...(media.synonyms || [])].filter((n): n is string => Boolean(n?.trim()));
    if (names.some((name) => sameTitle(name, title))) return [...new Set(names)];
  }
  return [];
}
/** Other names of a work ("Ataque a los titanes", "Shingeki no Kyojin"). AniList only receives the title. */
export async function otherTitles(title: string, signal?: AbortSignal): Promise<string[]> {
  const key = "titles:" + plain(title);
  const known = await cached<string[]>(key, WEEK);
  if (known) return known;
  try {
    const response = await fetch("https://graphql.anilist.co", {
      method: "POST", signal, credentials: "omit", referrerPolicy: "no-referrer",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ query: "query($search:String){Page(perPage:5){media(search:$search,type:MANGA){title{romaji english native} synonyms}}}", variables: { search: title.slice(0, 200) } }),
    });
    if (!response.ok) return [];
    const body = (await response.json()) as { data?: { Page?: { media?: Media[] } } };
    const names = namesOf(body.data?.Page?.media || [], title).filter((name) => !sameTitle(name, title));
    void remember(key, names);
    return names;
  } catch { return []; }
}
/** Names worth typing in a source's search box: readable ones first, at most three. */
export const searchable = (names: string[]) => names.filter((n) => /\p{Script=Latin}/u.test(n)).slice(0, 3);
