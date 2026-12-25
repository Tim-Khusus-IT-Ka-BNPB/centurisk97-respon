// Volcano status as upstream keeps it from MAGMA Indonesia (PVMBG, public/banjir/data/
// gunungapi_status.json): each volcano's level, 1 Normal to 4 Awas, and its danger radius. Read as
// it is, never recomputed. A file that fails this contract is "cannot know". No imports, so the
// Node import scripts share this contract.

type VolcanoLevel = 1 | 2 | 3 | 4;

type Volcano = {
  readonly nama: string;
  readonly prov: string;
  readonly level: VolcanoLevel;
  readonly radius_km?: number | null;
  readonly laporan?: string | null;
  readonly rekomendasi?: string | null;
};

export type VolcanoFile = {
  readonly sumber: string;
  readonly dibuat: string;
  readonly gunung: readonly Volcano[];
};

const isVolcano = (value: unknown) => {
  const one = value as Partial<Volcano> | null;
  return (
    typeof one?.nama === "string" &&
    typeof one.prov === "string" &&
    [1, 2, 3, 4].includes(one.level as number) &&
    (one.radius_km == null || (typeof one.radius_km === "number" && one.radius_km >= 0))
  );
};

export function checkVolcanoFile(json: unknown): VolcanoFile | null {
  const file = json as Partial<VolcanoFile> | null;
  if (typeof file?.sumber !== "string" || typeof file.dibuat !== "string" || Number.isNaN(Date.parse(file.dibuat)))
    return null;
  return Array.isArray(file.gunung) && file.gunung.length > 0 && file.gunung.every(isVolcano)
    ? (file as VolcanoFile)
    : null;
}

export type VolcanoSummary = {
  readonly source: string;
  readonly madeAt: string;
  // How many volcanoes stand at each level, 1 to 4.
  readonly counts: [number, number, number, number];
  // Those at Siaga or Awas, highest first: what a reader near one must keep away from.
  readonly raised: {
    readonly name: string;
    readonly province: string;
    readonly level: 3 | 4;
    readonly radiusKm: number | null;
    readonly report: string | null;
    readonly advice: string | null;
  }[];
};

// Only MAGMA's own pages are linked.
const MAGMA = /^https:\/\/magma\.esdm\.go\.id\//;

export function volcanoSummary(file: VolcanoFile): VolcanoSummary {
  const counts = [1, 2, 3, 4].map((level) => file.gunung.filter((one) => one.level === level).length);
  return {
    source: file.sumber,
    madeAt: file.dibuat,
    counts: counts as VolcanoSummary["counts"],
    raised: file.gunung
      .filter((one) => one.level >= 3)
      .sort((a, b) => b.level - a.level || a.nama.localeCompare(b.nama, "id"))
      .map((one) => ({
        name: one.nama,
        province: one.prov,
        level: one.level as 3 | 4,
        radiusKm: one.radius_km ?? null,
        advice: one.rekomendasi ?? null,
        report: one.laporan && MAGMA.test(one.laporan) ? one.laporan : null,
      })),
  };
}

// How PVMBG numbers its advice: "1. ...", "(1) ..." or "1) ...".
// What makes the number right after it no point's, "1.5." or "(lihat 1)", is taken along and looked at by hand: a
// page's script holds no lookbehind, which stops it whole in Safari before 16.4.
const NUMBERING = [/()\((\d+)\)/g, /([.,]?)(\d+)\.(?=\s)/g, /(\(?)(\d+)\)/g] as const;

// Where a sentence ends: never after an initial or a title, as in "G. Merapi" and "Prof. Dr.".
const SHORTENED = /(?:^|\P{L})\p{Lu}\p{L}{0,3}\.$/u;
function sentencesOf(text: string): string[] {
  const sentences: string[] = [];
  let before = "";
  for (const word of text.split(" ")) {
    const opens = before.endsWith(".") && !SHORTENED.test(before) && /^\p{Lu}/u.test(word);
    sentences.push(opens || before === "" ? word : `${sentences.pop()} ${word}`);
    before = word;
  }
  return sentences;
}

// PVMBG's advice as its own points, each cut into sentences. The words stay PVMBG's: only their numbers and spare
// spaces go. A number opens a point only when it is the next one, so "(lihat poin 1)" stays inside its point.
export function advicePoints(advice: string): readonly (readonly string[])[] {
  const text = advice.replace(/\s+/g, " ").replace(/\[ /g, "[").replace(/ \]/g, "]").trim();
  for (const numbering of NUMBERING) {
    const marks: RegExpExecArray[] = [];
    for (const found of text.matchAll(numbering))
      if (found[1] === "" && Number(found[2]) === marks.length + 1) marks.push(found);
    if (marks[0]?.index !== 0) continue;
    return marks.map((mark, at) => sentencesOf(text.slice(mark.index + mark[0].length, marks[at + 1]?.index).trim()));
  }
  return text === "" ? [] : [sentencesOf(text)];
}

const KM = /(\d+(?:[.,]\d+)?) ?(?:km|kilometer)\b/gi;

// PVMBG names a farther reach along some rivers or sectors than the plain radius.
export const reachesFarther = (radiusKm: number | null, advice: string | null): boolean =>
  radiusKm !== null &&
  advice !== null &&
  [...advice.matchAll(KM)].some((found) => Number((found[1] as string).replace(",", ".")) > radiusKm);
