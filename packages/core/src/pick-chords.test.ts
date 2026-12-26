import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseChord } from "./chord.ts";
import { MAX_PICK_TEXT_LENGTH, pickChords, type PickedChord } from "./pick-chords.ts";

/** 読み取りの成功を期待して、拾った並びを返す。 */
function picked(text: string): readonly PickedChord[] {
  const result = pickChords(text);
  if (!result.ok) throw new Error(`失敗: ${result.reason}`);
  return result.chords;
}

/** 読めた記号はそのまま、読めない候補は `?` を付けて返す。 */
const symbols = (text: string) => picked(text).map((c) => (c.readable ? c.symbol : `?${c.text}`));

describe("pickChords: 拾い出し", () => {
  it("空白・改行・縦棒・日本語で区切り、出現順に返す", () => {
    expect(symbols("| C  |  Am |\n\n F　G7\tDm｜Em\r\nあC。G")).toEqual(["C", "Am", "F", "G7", "Dm", "Em", "C", "G"]);
    expect(symbols("[C] key.Am:F")).toEqual(["C", "Am", "F"]);
  });

  it("歌詞の混じるテキストからコードだけを拾う", () => {
    const text = "C          G\n君の声が聞こえる\nAm 夜空に F 響くよ\n";
    expect(symbols(text)).toEqual(["C", "G", "Am", "F"]);
  });

  it("全角・♯♭・ダッシュ類を半角にそろえ、º は ° にする", () => {
    expect(symbols("Ｃ♯ｍ７　Ｂ♭　C−7 D‐7 E–7 Cº7")).toEqual(["C#m7", "Bb", "Cm7", "Dm7", "Em7", "C°7"]);
  });

  it("Aメロ・N.C.・D.C.・D.S.・キー表記・繰り返し記号は拾わない", () => {
    expect(symbols("Aメロ Bメロ Gメロ N.C. D.C. D.S.")).toEqual([]);
    expect(symbols("Key: G\nkey=Am\nキー＝A\nキー Bb\nKey:F#")).toEqual([]);
    expect(symbols("C x2 (x4) Cx2 G7x3")).toEqual(["C", "C", "G7"]);
    expect(symbols("Key\nC")).toEqual(["C"]); // 改行をまたいだ音名は、キーの表記ではない
  });

  it("拾わないものを飛び越えて、斜線や括弧をつながない", () => {
    expect(symbols("C x2 /G")).toEqual(["C"]);
    expect(symbols("C x2 (9)")).toEqual(["C"]);
  });

  it("英単語は語ごと捨てる（単独の A はコードになる）", () => {
    expect(symbols("Baby Every Cry Add Dim Aug Dad Good night")).toEqual([]);
    expect(symbols("A day")).toEqual(["A"]);
  });

  it("括弧は中身がコードの一部のときだけ語に含める", () => {
    expect(symbols("C (x2)")).toEqual(["C"]);
    expect(symbols("Am(歌詞)")).toEqual(["Am"]);
    expect(symbols("G (Am F)")).toEqual(["G", "Am", "F"]);
    expect(symbols("(C G)")).toEqual(["C", "G"]);
    expect(symbols("C (on E)")).toEqual(["C/E"]);
    expect(symbols("C (add9) C7 (9, 13) C（add9）")).toEqual(["Cadd9", "C7(9,13)", "Cadd9"]);
    expect(symbols("C(add9)/E C7(b9) /G")).toEqual(["Cadd9/E", "C7(b9)/G"]);
    expect(symbols("C(M7) Am (Intro)")).toEqual(["?C(M7)", "Am"]);
    expect(symbols("C\n(9)")).toEqual(["C"]);
  });

  it("ハイフンとカンマは、次が音名のときだけ区切る", () => {
    expect(symbols("Am7-5-D7")).toEqual(["Am7-5", "D7"]);
    expect(symbols("C-7")).toEqual(["Cm7"]);
    expect(symbols("C--G")).toEqual(["C", "G"]);
    expect(symbols("C,F,G")).toEqual(["C", "F", "G"]);
    expect(symbols("C7(9,13),F7")).toEqual(["C7(9,13)", "F7"]);
    expect(symbols("C-G-Am")).toEqual(["C", "G", "Am"]);
  });

  it("空白の後の on＋音名は、前の語のベース音にする", () => {
    expect(symbols("C onG")).toEqual(["C/G"]);
    expect(symbols("Am7　onF# C(add9) onE")).toEqual(["Am7/F#", "Cadd9/E"]);
    expect(symbols("C onBb")).toEqual(["C/Bb"]);
    // 音名の後ろに英字が続くのは英単語。前のコードを巻き込まない
    expect(symbols("C onAir")).toEqual(["C"]);
    // 前後とも空白の on と、改行をまたぐ on はつながない
    expect(symbols("C on G")).toEqual(["C", "G"]);
    expect(symbols("C\nonG")).toEqual(["C"]);
  });

  it("語の末尾のカンマは区切りにする", () => {
    expect(symbols("C, G, Am,")).toEqual(["C", "G", "Am"]);
  });

  it("斜線はベース音につなぐか、区切りにする", () => {
    expect(symbols("Am /G")).toEqual(["Am/G"]);
    expect(symbols("C / F / G")).toEqual(["C", "F", "G"]);
    expect(symbols("C / / / F")).toEqual(["C", "F"]);
    expect(symbols("C//F G ///")).toEqual(["C", "F", "G"]);
    expect(symbols("C / /G")).toEqual(["C"]); // 連続する斜線の後ろの /G は、根音で始まらない
    expect(symbols("C／E")).toEqual(["C/E"]);
    expect(symbols("C/ G")).toEqual(["?C/", "G"]);
  });
});

describe("pickChords: 別表記", () => {
  it.each([
    ["Cmaj", "C"],
    ["CMaj", "C"],
    ["CMAJ", "C"],
    ["CM", "C"],
    ["CM/E", "C/E"],
    ["Cmin", "Cm"],
    ["CMin7", "Cm7"],
    ["C-", "Cm"],
    ["C-7", "Cm7"],
    ["C-/E", "Cm/E"],
    ["CMaj7", "CM7"],
    ["CMAJ7", "CM7"],
    ["CΔ", "CM7"],
    ["CΔ7", "CM7"],
    ["C△", "CM7"],
    ["C△7", "CM7"],
    ["Cmaj9", "CM9"],
    ["CMaj9", "CM9"],
    ["Csus", "Csus4"],
    ["CSus", "Csus4"],
    ["C7sus", "C7sus4"],
    ["CDim", "Cdim"],
    ["CDim7", "Cdim7"],
    ["CAug", "Caug"],
    ["CAdd9", "Cadd9"],
    ["CSus2", "Csus2"],
    ["Cm7b5", "Cm7-5"],
    ["Cm7(-5)", "Cm7-5"],
    ["Cø7", "Cm7-5"],
    ["Cmmaj7", "CmM7"],
    ["Cm(maj7)", "CmM7"],
    ["Cm(Maj7)", "CmM7"],
    ["Cm(M7)", "CmM7"],
    ["C(add9)", "Cadd9"],
    ["C7b9", "C7(b9)"],
    ["C7#9", "C7(#9)"],
    ["CM7#11", "CM7(#11)"],
    ["C7(-9)", "C7(b9)"],
    ["C7(+9)", "C7(#9)"],
    ["C7(sus4)", "C7sus4"],
    ["ConE", "C/E"],
    ["C(onE)", "C/E"],
    ["ConF#", "C/F#"],
    ["AmonG", "Am/G"],
    ["C7M", "CM7"],
    ["C7M/G", "CM7/G"],
    ["C7MonE", "CM7/E"],
    ["C7M(9)", "CM7(9)"],
    ["C7M#11", "CM7(#11)"],
    ["Dm7M", "DmM7"],
    ["C(7M)", "CM7"],
    ["Dm (7M)", "DmM7"],
  ])("%s を %s に読み替える", (written, expected) => {
    expect(symbols(written)).toEqual([expected]);
  });

  it("三和音への読み替えは根音の直後だけ。ほかの位置の M・maj は黙って消さず、読めない候補にする", () => {
    expect(symbols("C7maj C6M CmM Cmmaj")).toEqual(["?C7maj", "?C6M", "?CmM", "?Cmmaj"]);
  });

  it("読み替えは表の順に重ねる（min7b5 は m7-5 になる）", () => {
    expect(symbols("Cmin7b5")).toEqual(["Cm7-5"]);
    expect(symbols("CMin7(-5)/Bb")).toEqual(["Cm7-5/Bb"]);
  });
});

describe("pickChords: 読めない候補と失敗", () => {
  it("読めない候補は、書かれた形と根音を付けて返す", () => {
    expect(picked("C7-9 C#11 Bbm11 C7(#5) C7alt")).toEqual([
      { readable: false, text: "C7-9", root: { letter: "C", accidental: "" } },
      { readable: false, text: "C#11", root: { letter: "C", accidental: "#" } },
      { readable: false, text: "Bbm11", root: { letter: "B", accidental: "b" } },
      { readable: false, text: "C7(#5)", root: { letter: "C", accidental: "" } },
      { readable: false, text: "C7alt", root: { letter: "C", accidental: "" } },
    ]);
  });

  it(`${MAX_PICK_TEXT_LENGTH} 文字（NFKC の前）を超えたら切り詰めず失敗し、ちょうどは通る`, () => {
    expect(MAX_PICK_TEXT_LENGTH).toBe(10000);
    expect(symbols("C".padEnd(10000, " "))).toEqual(["C"]);
    expect(pickChords("C".padEnd(10001, " "))).toEqual({ ok: false, reason: "too-long" });
    // NFKC で 4 文字に広がる文字は、広げる前で数える
    expect(pickChords("㍿".repeat(10000))).toEqual({ ok: true, chords: [] });
  });

  it.each(["", "  \n ", "歌詞だけの行", "N.C."])("コードが無いテキスト（%j）は空の並びを返す", (text) => {
    expect(pickChords(text)).toEqual({ ok: true, chords: [] });
  });

  // コードの部品を混ぜて、読み替えの枝まで届くようにする
  const FRAGMENTS = [
    "C", "D", "E", "F", "G", "A", "B", "#", "b", "m", "M", "maj", "min", "sus", "add", "dim", "aug", "alt", "on",
    "7", "9", "11", "5", "2", "4", "(", ")", "-", ",", "/", "+", "△", "Δ", "ø", "°", "º", " ", "　", "\n", "x",
    "Key", "キー", "メロ", ".", ":", "=", "♯", "♭", "Ｃ",
  ];
  const anyText = fc.oneof(
    fc.string({ unit: "binary", maxLength: 200 }),
    fc.array(fc.constantFrom(...FRAGMENTS), { maxLength: 60 }).map((list) => list.join("")),
  );

  it("性質: どんな文字列でも例外を投げない", () => {
    fc.assert(
      fc.property(anyText, (text) => {
        expect(pickChords(text).ok).toBe(true);
      }),
      { numRuns: 500 },
    );
  });

  it("性質: 読めた記号は必ず parseChord で読める", () => {
    fc.assert(
      fc.property(anyText, (text) => {
        for (const chord of picked(text)) {
          if (chord.readable) expect(parseChord(chord.symbol).ok).toBe(true);
        }
      }),
      { numRuns: 500 },
    );
  });

  it.each([" ", "(", "-", "/", "C(", "C (", "C ", " /", " on", "Key ", "CM", "A-", "Cadd"])(
    "上限いっぱいの意地悪な入力（%j の繰り返し）でも、すぐに返る",
    (unit) => {
      const text = unit.repeat(Math.floor(MAX_PICK_TEXT_LENGTH / unit.length));
      const start = performance.now();
      expect(pickChords(text).ok).toBe(true);
      expect(performance.now() - start).toBeLessThan(1000);
    },
  );
});
