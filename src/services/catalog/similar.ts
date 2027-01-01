import { showAdultSources } from "@/services/suwayomi/client";
import { sameTitle } from "@/services/catalog/titles";

export type Similar = { id: number; title: string; search: string; cover: string; note: string };
type Media = { id: number; type: string; isAdult: boolean; title: { romaji?: string; english?: string }; coverImage?: { large?: string }; startDate?: { year?: number }; averageScore?: number };
type Found = Media & { synonyms?: string[]; recommendations: { nodes: { rating: number; mediaRecommendation: Media | null }[] } };
const FIELDS = "id type isAdult title{romaji english} coverImage{large} startDate{year} averageScore";
const QUERY = `query($search:String){Page(perPage:5){media(search:$search,type:MANGA){${FIELDS} synonyms recommendations(sort:RATING_DESC,perPage:18){nodes{rating mediaRecommendation{${FIELDS}}}}}}}`;

export function pickSimilar(found: Found[], title: string, adult: boolean): Similar[] {
  const work = found.find((m) => [m.title.romaji, m.title.english, ...(m.synonyms || [])].some((name) => sameTitle(name, title))) || found[0];
  return (work?.recommendations.nodes || []).flatMap(({ rating, mediaRecommendation: m }) =>
    !m || rating < 1 || m.type !== "MANGA" || (m.isAdult && !adult) ? [] : [{
      id: m.id, title: m.title.english || m.title.romaji || "", search: m.title.romaji || m.title.english || "",
      cover: m.coverImage?.large || "", note: [m.startDate?.year, m.averageScore && m.averageScore + " %"].filter(Boolean).join(" · "),
    }]).filter((m) => m.title);
}
/** AniList readers' recommendations. Only the title is sent, and only when the user opens the section. */
export async function similarTo(title: string, signal: AbortSignal): Promise<Similar[]> {
  const response = await fetch("https://graphql.anilist.co", {
    method: "POST", signal, credentials: "omit", referrerPolicy: "no-referrer",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ query: QUERY, variables: { search: title.slice(0, 200) } }),
  });
  if (!response.ok) throw new Error("HTTP " + response.status);
  const body = (await response.json()) as { data?: { Page?: { media?: Found[] } } };
  return pickSimilar(body.data?.Page?.media || [], title, showAdultSources());
}
