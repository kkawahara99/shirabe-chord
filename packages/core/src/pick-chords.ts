import type { NoteSelection } from "./chord-builder.ts";
import { parseChord } from "./chord.ts";

// 他サイトから貼り付けた雑なテキストからコードを拾う。共有の検証が使う記号の文法（ADR 0016）は変えず、
// 別表記はここだけで読み替える（docs/adr/0043-import-chords-from-pasted-text.md）。

/** 読み取るテキストの上限（NFKC の前の長さ）。超えたら切り詰めずに失敗にする。 */
export const MAX_PICK_TEXT_LENGTH = 10000;

/** 拾った 1 つ。読めた記号は `parseChord` で読める。読めない候補は、書かれた形と根音を持つ。 */
export type PickedChord =
  | { readonly readable: true; readonly symbol: string }
  | { readonly readable: false; readonly text: string; readonly root: NoteSelection };

export type PickChordsResult =
  | { readonly ok: true; readonly chords: readonly PickedChord[] }
  | { readonly ok: false; readonly reason: "too-long" };

// 以下の正規表現は、長い入力で後戻りが積み重ならない形にしてある（繰り返しの先頭を後読みで絞る、など）。

/** `º` は NFKC で `o` になるので、先に `°` にする。 */
function normalize(text: string): string {
  return text.replaceAll("º", "°").normalize("NFKC").replaceAll("♯", "#").replaceAll("♭", "b").replace(/[−‐–]/g, "-");
}

/** コードに見えるが拾わないもの（曲の構成、演奏記号、キーの表記、繰り返し）。 */
const IGNORED: readonly RegExp[] = [
  /[A-G]メロ/g,
  /(?:N\.C|D\.C|D\.S)\.?/g,
  /(?<![A-Za-z])(?:[Kk]ey|KEY|キー)[ \t:=]*[A-G][#b]?/g,
  /[xX]\d+/g,
];

/**
 * 連続する斜線は区切り。空白の後のベース音（`Am /G`・`C onG`）は前の語につなぐ。
 * 斜線は直後が音名のとき、`on` は音名の後ろに英字が続かないとき（`onAir` は英単語）だけ。
 */
function joinBass(text: string): string {
  return text
    .replace(/\/{2,}/g, "|")
    .replace(/(?<![\s/])[^\S\r\n]+\/(?=[A-G])/g, "/")
    .replace(/(?<![\s/,])[^\S\r\n]+(?=on[A-G][#b]?(?![A-Za-z]))/g, "");
}

const WORD = /[A-Za-z0-9#+\-,/△Δø°]*/y;
const BRACKETS = /[^\S\r\n]*\(([^()\r\n]*)\)/y;
/** 語に含める括弧の中身（空白を詰めたあと）。ほかの括弧は区切りにする。 */
const BRACKET_CONTENT = /^(?:[0-9#b+\-,]+|add9|sus4|maj7|Maj7|M7|7M|on[A-G][#b]?)$/;

/** 語に分ける。根音で始まる語は、直後のコードの一部らしい括弧も含める。 */
function splitWords(text: string): string[] {
  const words: string[] = [];
  let at = 0;
  const readWord = () => {
    WORD.lastIndex = at;
    const found = WORD.exec(text)![0];
    at += found.length;
    return found;
  };
  while (at < text.length) {
    let word = readWord();
    if (word === "") {
      at++;
      continue;
    }
    while (/^[A-G]/.test(word)) {
      BRACKETS.lastIndex = at;
      const brackets = BRACKETS.exec(text);
      const content = brackets?.[1]!.replace(/\s/g, "");
      if (brackets === null || !BRACKET_CONTENT.test(content!)) break;
      at += brackets[0].length;
      word += `(${content})${readWord()}`;
    }
    words.push(word);
  }
  return words;
}

/** `-` と `,` は、次が音名のときだけ区切る。連続する `-` と、語の末尾の `,` はいつも区切り。 */
function splitChords(word: string): string[] {
  return word.split(/-{2,}|[-,](?=[A-G])/).map((part) => part.replace(/(?<!,),+$/, ""));
}

/** 大文字の根音で始まり、残りがコードの語彙だけでできた語。英単語（`Every`・`Add`）はここで落ちる。 */
const CANDIDATE = /^[A-G](?:maj|Maj|MAJ|min|Min|dim|Dim|aug|Aug|sus|Sus|add|Add|alt|on(?=[A-G])|[mMA-G0-9#b+\-(),/△Δø°])*$/;

/** 別表記の読み替え。上から順に重ねて当てる（`min7b5` → `m7b5` → `m7-5`）。対象は根音より後ろ。 */
const ALIASES: readonly (readonly [RegExp, string])[] = [
  // 根音の直後で後ろに数字が無ければ三和音。ほかの位置は消さない（`C7M` は CM7 の意味で、`C7` にすると別のコードになる）。
  // `Maj`・`Min` の `M` だけを消さないようにする
  [/^(?:maj|Maj|MAJ|M(?!aj|AJ|in))(?!\d)/, ""],
  [/min|Min/g, "m"],
  [/^-(?=7|\/|on|\(on|$)/, "m"],
  // `7M` は M7 の別の書き方（`Dm7M` は mM7）。後ろの行が `M7#11` を読むので、先に直す
  [/\(7M\)|7M(?=$|[/(#]|on)/g, "M7"],
  [/Maj7|MAJ7|[Δ△]7?/g, "M7"],
  [/maj9|Maj9/g, "M9"],
  [/sus(?!\d)/g, "sus4"],
  [/m7b5|m7\(-5\)|ø7/g, "m7-5"],
  [/mmaj7|m\(maj7\)|m\(M7\)/g, "mM7"],
  [/\(add9\)/g, "add9"],
  [/7b9/g, "7(b9)"],
  [/7#9/g, "7(#9)"],
  [/M7#11/g, "M7(#11)"],
  [/7\(-9\)/g, "7(b9)"],
  [/7\(\+9\)/g, "7(#9)"],
  [/7\(sus4\)/g, "7sus4"],
  [/\(on([A-G][#b]?)\)|on([A-G][#b]?)/g, "/$1$2"],
];

function toPickedChord(candidate: string): PickedChord {
  const [rootName, letter, accidental] = /^([A-G])([#b]?)/.exec(candidate)!;
  const rest = candidate.slice(rootName.length).replace(/Dim|Aug|Sus|Add/g, (word) => word.toLowerCase());
  const symbol = rootName + ALIASES.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), rest);
  if (parseChord(symbol).ok) return { readable: true, symbol };
  const root = { letter, accidental } as NoteSelection;
  return { readable: false, text: candidate, root };
}

/** テキストから、出現順にコードを拾う。どんな文字列でも例外を投げない。 */
export function pickChords(text: string): PickChordsResult {
  if (text.length > MAX_PICK_TEXT_LENGTH) return { ok: false, reason: "too-long" };
  // 空白でなく区切りに置き換える（空白にすると、前後の斜線や括弧がつながる）
  const cleaned = IGNORED.reduce((rest, pattern) => rest.replace(pattern, "|"), normalize(text));
  const chords = splitWords(joinBass(cleaned))
    .flatMap(splitChords)
    .filter((part) => CANDIDATE.test(part))
    .map(toPickedChord);
  return { ok: true, chords };
}
