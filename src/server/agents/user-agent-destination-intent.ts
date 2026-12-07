import { COUNTRY_EN } from "../adapters/main.js";

const aliases = new Map<string, string>([
  ...Object.entries(COUNTRY_EN).flatMap(([native, english]) => [
    [native, native] as [string, string],
    [english.toLowerCase(), native] as [string, string],
  ]),
  ["香港", "中国香港"],
  ["hk", "中国香港"],
  ["uk", "英国"],
  ["usa", "美国"],
  ["eu", "欧盟"],
  ["the united kingdom", "英国"],
  ["the united states", "美国"],
  ["european union", "欧盟"],
  ["德國", "德国"],
  ["英國", "英国"],
  ["美國", "美国"],
  ["法國", "法国"],
  ["澳洲", "澳大利亚"],
  ["紐西蘭", "新西兰"],
]);
const countryName = `(?:${[...aliases.keys()]
  .sort((a, b) => b.length - a.length)
  .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  .join("|")})(?![a-z])`;
const preference = new RegExp(
  `(?:\\b(?:i (?:want|hope|would like|plan) to (?:work in|study in|live in|explore|compare|go to)|i(?: am|'m) (?:considering|interested in)|i prefer|please compare|compare)\\s+|(?:想比[较較]|希望比[较較]|[优優]先考[虑慮]|我想|(?:^|[，。；,\\s])想|希望|打算|有意|想要|考[虑慮])(?:去|到|在)?\\s*)(${countryName}(?:\\s*(?:\\band\\b|\\bor\\b|[,、，]|和|或|以及)\\s*${countryName})*)`,
  "giu",
);
const allDestinations =
  /\b(?:return to|go back to|show|consider|explore|include)\s+all\s+(?:destinations|countries|pathways)\b|\b(?:no destination preference|any country|all destinations are (?:fine|okay))\b|(?:返回|回到|恢复|恢復|查看|考虑|考慮|探索)(?:全部|所有)(?:国家|國家|目的地|路径|路徑)|(?:不限|不限制)(?:国家|國家|目的地)|(?:国家|國家|目的地)(?:不限|不限制)|(?:所有|全部)(?:国家|國家|目的地)(?:都可以|均可)/giu;
// Only a standalone first-person declaration clears a destination restriction.
// Surrounding background sentences are still extracted and confirmed normally.
const openDestinations =
  /(?:^|(?<=[.!;\n]))\s*[“"]?I(?: am|['’]m) open to (?:different|all|any) (?:countries|destinations)\b(?=\s*(?:[.!;”"]|$))/giu;
const deniedBefore =
  /\b(?:don't|do not|not|never)\b[^.!?,]{0,20}$|[不沒没][^。！？；，]{0,8}$/iu;

/** Only explicit intent changes scope. A country in background is never intent. */
export function destinationIntent(message: string) {
  const entries = [...message.matchAll(preference)].filter(
    (match) => !deniedBefore.test(message.slice(0, match.index)),
  );
  const resets = [
    ...message.matchAll(allDestinations),
    ...message.matchAll(openDestinations),
  ]
    .filter((match) => !deniedBefore.test(message.slice(0, match.index)))
    .sort((a, b) => a.index - b.index);
  const latestPreference = entries.at(-1);
  const reset = resets.at(-1);
  if (reset && (!latestPreference || reset.index > latestPreference.index))
    return { match: reset, destinations: [] as string[] };
  if (!latestPreference) return undefined;
  const destinations = [
    ...latestPreference[1].matchAll(new RegExp(countryName, "giu")),
  ].flatMap(([alias]) => aliases.get(alias.toLowerCase()) ?? []);
  return { match: latestPreference, destinations: [...new Set(destinations)] };
}
