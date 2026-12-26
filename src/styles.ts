import { getStaticFiles } from "remotion";
/** One line per video in public/styles. ratio = width / height of the video, start = second it begins at, sound = seconds of its sound that are heard. */
export type Part = { ratio: number; start: number };
export type Kind = "example" | "template" | "result";
export const STYLES: Record<1 | 2 | 3, Record<Kind, Part>> = {
  1: { example: { ratio: 9 / 16, start: 0 }, template: { ratio: 9 / 16, start: 0 }, result: { ratio: 9 / 16, start: 0 } },
  2: { example: { ratio: 16 / 9, start: 0 }, template: { ratio: 16 / 9, start: 0 }, result: { ratio: 16 / 9, start: 0 } },
  3: { example: { ratio: 4 / 5, start: 0 }, template: { ratio: 4 / 5, start: 0 }, result: { ratio: 4 / 5, start: 0 } },
};
/** The made-up customer and his file. */
export const CUSTOMER = { name: "Yusuf", file: "My recitation.m4a", title: "My recitation", long: "0:34", size: "0.6 MB" };
export const fileOf = (n: 1 | 2 | 3, k: Kind): string | null => { const f = `styles/${n}-${k}.mp4`; return getStaticFiles().some((x) => x.name === f) ? f : null; };
