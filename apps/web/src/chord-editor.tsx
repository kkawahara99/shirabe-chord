import {
  buildChordSymbol,
  CHORD_QUALITIES,
  TENSIONS,
  tensionsConflictingWith,
  type Accidental,
  type ChordSelection,
  type NoteLetter,
  type NoteSelection,
  type Tension,
} from "@shirabe-chord/core";
import { useId, useState } from "react";
import { displayQuality, displayTension } from "./display-symbol.ts";

// コードを選択式で直す部品。編集パネルとインポートの確認画面で使う。

const LETTERS: readonly NoteLetter[] = ["C", "D", "E", "F", "G", "A", "B"];
const ACCIDENTALS: readonly { value: Accidental; label: string }[] = [
  { value: "", label: "なし" },
  { value: "#", label: "♯" },
  { value: "b", label: "♭" },
];

/**
 * 種類の並びと見出し。`names` は記号に出す名前（`CHORD_QUALITIES` の `names[0]`）で、空文字は三和音の M。
 * `basic` は初めから出す名前、`more` は「…」で開くと加わる名前。
 */
const QUALITY_GROUPS: readonly { title: string; basic: readonly string[]; more: readonly string[] }[] = [
  { title: "三和音", basic: ["", "m"], more: ["aug", "dim", "sus2", "sus4"] },
  { title: "7th", basic: ["7", "M7", "m7"], more: ["mM7", "m7-5", "dim7", "7sus4"] },
  { title: "6・9・13 系", basic: [], more: ["6", "m6", "9", "M9", "m9", "add9", "13"] },
];

// コアの種類の一覧が増えたのに、画面の選択肢が足りないとき、ここで気づく。
const listedNames = QUALITY_GROUPS.flatMap((g) => [...g.basic, ...g.more]);
const HIDDEN_QUALITIES = new Set(QUALITY_GROUPS.flatMap((g) => g.more));
if (
  listedNames.length !== CHORD_QUALITIES.length ||
  !CHORD_QUALITIES.every((q) => listedNames.includes(q.names[0]!))
) {
  throw new Error("画面の種類の選択肢が、コアの種類の一覧と食い違っています");
}
const TENSIONABLE = new Set(CHORD_QUALITIES.filter((q) => q.tensionable).map((q) => q.names[0]!));

/** 同時に使えないテンションは画面で選べないので、失敗は起きない。起きたら空の記号にして、図の失敗として出す。 */
export function symbolOf(selection: ChordSelection): string {
  const built = buildChordSymbol(selection);
  return built.ok ? built.symbol : "";
}

function RadioGroup<T extends string>(props: {
  legend: string;
  name: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="choices" disabled={props.disabled}>
      <legend>{props.legend}</legend>
      {props.options.map((option) => (
        <label key={option.value} className="choice">
          <input
            type="radio"
            name={props.name}
            checked={props.value === option.value}
            disabled={props.disabled}
            onChange={() => props.onChange(option.value)}
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}

const NO_BASS = "none";

/** 音名と変化記号の 2 組で音を選ぶ。`optional` が真なら、音名に「なし」を足す（ベース音。オンコードにしない）。 */
function NotePicker(props: {
  title: string;
  selected: NoteSelection | null;
  optional: boolean;
  onChange: (note: NoteSelection | null) => void;
}) {
  const { selected } = props;
  const id = useId();
  const letterOptions: { value: string; label: string }[] = LETTERS.map((l) => ({ value: l, label: l }));
  if (props.optional) letterOptions.push({ value: NO_BASS, label: "なし" });
  return (
    <>
      <RadioGroup
        legend={`${props.title}の音名`}
        name={`${id}-letter`}
        options={letterOptions}
        value={selected?.letter ?? NO_BASS}
        onChange={(value) =>
          props.onChange(
            value === NO_BASS ? null : { letter: value as NoteLetter, accidental: selected?.accidental ?? "" },
          )
        }
      />
      <RadioGroup
        legend={`${props.title}の変化記号`}
        name={`${id}-accidental`}
        options={ACCIDENTALS}
        value={selected?.accidental ?? ""}
        disabled={selected === null}
        onChange={(accidental) => selected && props.onChange({ ...selected, accidental })}
      />
    </>
  );
}

export function ChordTab(props: { selection: ChordSelection; onChange: (selection: ChordSelection) => void }) {
  const { selection, onChange } = props;
  /** 「…」を手で開いたか。この部品はコードやタブを替えると作り直されるので、そのとき捨てられ、選んでいる種類で決め直される。 */
  const [manuallyOpen, setManuallyOpen] = useState(false);
  const id = useId();
  const hiddenSelected = HIDDEN_QUALITIES.has(selection.quality);
  const expanded = manuallyOpen || hiddenSelected;
  return (
    <>
      <NotePicker
        title="根音"
        selected={selection.root}
        optional={false}
        onChange={(root) => root && onChange({ ...selection, root })}
      />
      <fieldset className="choices">
        <legend>種類</legend>
        {QUALITY_GROUPS.map((qualityGroup, i) => {
          const names = expanded ? [...qualityGroup.basic, ...qualityGroup.more] : qualityGroup.basic;
          if (names.length === 0) return null;
          return (
          <div key={qualityGroup.title} role="group" aria-labelledby={`${id}-group-${i}`} className="quality-group">
            <span id={`${id}-group-${i}`} className="quality-group-title">
              {qualityGroup.title}
            </span>
            <div className="quality-chips">
              {names.map((name) => (
                <label key={name} className="choice">
                  <input
                    type="radio"
                    name={`${id}-quality`}
                    checked={selection.quality === name}
                    onChange={() =>
                      onChange({
                        ...selection,
                        quality: name,
                        tensions: TENSIONABLE.has(name) ? selection.tensions : [],
                      })
                    }
                  />
                  {displayQuality(name)}
                </label>
              ))}
            </div>
          </div>
          );
        })}
        <button
          type="button"
          className="more-qualities"
          aria-label="ほかの種類"
          aria-expanded={expanded}
          disabled={hiddenSelected}
          onClick={() => setManuallyOpen(!manuallyOpen)}
        >
          …
        </button>
      </fieldset>
    </>
  );
}

export function ExtrasTab(props: { selection: ChordSelection; onChange: (selection: ChordSelection) => void }) {
  const { selection, onChange } = props;
  const tensionable = TENSIONABLE.has(selection.quality);
  const blocked = new Set<Tension>(selection.tensions.flatMap((t) => tensionsConflictingWith(t)));

  const toggleTension = (tension: Tension, checked: boolean) =>
    onChange({
      ...selection,
      tensions: checked ? [...selection.tensions, tension] : selection.tensions.filter((t) => t !== tension),
    });

  return (
    <>
      <fieldset className="choices" disabled={!tensionable}>
        <legend>テンション</legend>
        {TENSIONS.map((tension) => (
          <label key={tension} className="choice">
            <input
              type="checkbox"
              checked={selection.tensions.includes(tension)}
              disabled={!tensionable || blocked.has(tension)}
              onChange={(event) => toggleTension(tension, event.target.checked)}
            />
            {displayTension(tension)}
          </label>
        ))}
      </fieldset>
      <NotePicker
        title="ベース音"
        selected={selection.bass}
        optional
        onChange={(bass) => onChange({ ...selection, bass })}
      />
    </>
  );
}
