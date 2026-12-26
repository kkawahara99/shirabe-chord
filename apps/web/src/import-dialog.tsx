import {
  MAX_PICK_TEXT_LENGTH,
  MAX_PROGRESSION_CHORDS,
  pickChords,
  type ChordSelection,
  type NoteSelection,
  type PickedChord,
} from "@shirabe-chord/core";
import { useEffect, useRef, useState } from "react";
import { ChordTab, ExtrasTab, symbolOf } from "./chord-editor.tsx";
import { displaySymbol } from "./display-symbol.ts";
import { Icon } from "./icon.tsx";
import { selectionOf } from "./import-score.ts";

/** 確認画面の 1 つ。`unreadable` は読めなかった候補の書かれた形（直すと `null`）。 */
type Item = { readonly key: number; readonly selection: ChordSelection; readonly unreadable: string | null };

const triad = (root: NoteSelection): ChordSelection => ({ root, quality: "", tensions: [], bass: null });

/** 読めた記号は選択の形に直す。直せないものは読めない候補（根音の三和音）にする。 */
function toItem(picked: PickedChord, key: number): Item {
  if (!picked.readable) return { key, selection: triad(picked.root), unreadable: picked.text };
  const selection = selectionOf(picked.symbol);
  if (selection !== null) return { key, selection, unreadable: null };
  const [, letter, accidental] = /^([A-G])([#b]?)/.exec(picked.symbol)!;
  return { key, selection: triad({ letter, accidental } as NoteSelection), unreadable: picked.symbol };
}

/** 「反映」を押せない理由。押せるなら `null`。 */
function blockedReason(items: readonly Item[]): string | null {
  if (items.length === 0) return "コードがありません";
  if (items.some((item) => item.unreadable !== null)) return "読めないコードがあります。直すか「×」で消してください";
  const over = items.length - MAX_PROGRESSION_CHORDS;
  return over > 0 ? `コードは${MAX_PROGRESSION_CHORDS}個までです。あと${over}個消してください` : null;
}

/**
 * 貼り付けたテキストからコードを拾い、整えてから進行を置き換えるダイアログ（docs/adr/0043）。
 * テキストはこの部品の中だけに持ち、保存も送信もしない。閉じると捨てる。
 */
export function ImportDialog(props: { onClose: () => void; onApply: (chords: readonly ChordSelection[]) => void }) {
  const [text, setText] = useState("");
  /** `null` はテキストを入れる段階。 */
  const [items, setItems] = useState<readonly Item[] | null>(null);
  /** 直しているコードの `key`。 */
  const [editing, setEditing] = useState<number | null>(null);
  const [tooLong, setTooLong] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const chordButtons = useRef(new Map<number, HTMLButtonElement>());
  const editorArea = useRef<HTMLDivElement>(null);
  /** 描画のあとでフォーカスを移す先（押したボタンが消えるとき）。数はコードの `key`。 */
  const pendingFocus = useRef<number | "panel" | "textarea" | null>("textarea");

  useEffect(() => {
    const target = pendingFocus.current;
    pendingFocus.current = null;
    if (target === null) return;
    if (target === "textarea") textarea.current?.focus();
    else if (target === "panel") panel.current?.focus();
    else chordButtons.current.get(target)?.focus();
  });
  useEffect(() => {
    if (editing !== null && typeof editorArea.current?.scrollIntoView === "function") {
      editorArea.current.scrollIntoView({ block: "nearest" });
    }
  }, [editing]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // 日本語の変換を取り消す Esc で、入力を捨てない
      if (event.key === "Escape" && !event.isComposing) props.onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  const read = () => {
    const result = pickChords(text);
    setTooLong(!result.ok);
    if (!result.ok) return;
    setItems(result.chords.map(toItem));
    setEditing(null);
    pendingFocus.current = "panel";
  };
  const backToText = () => {
    setItems(null);
    pendingFocus.current = "textarea";
  };
  const change = (key: number, selection: ChordSelection) =>
    setItems(items!.map((item) => (item.key === key ? { key, selection, unreadable: null } : item)));
  const remove = (index: number) => {
    const rest = items!.filter((_, i) => i !== index);
    setItems(rest);
    if (items![index]!.key === editing) setEditing(null);
    pendingFocus.current = (rest[index] ?? rest[index - 1])?.key ?? "panel";
  };

  const edited = items?.find((item) => item.key === editing);
  const reason = items === null ? null : blockedReason(items);

  return (
    <div className="dialog-backdrop">
      <div role="dialog" aria-modal="true" aria-labelledby="import-dialog-title" className="dialog" tabIndex={-1} ref={panel}>
        <h2 id="import-dialog-title">コードをインポート</h2>
        {items === null ? (
          <>
            <label className="field">
              貼り付けるテキスト
              {/* 上限は読み取るときに調べる（maxLength は黙って切り詰める）。スペルチェックは、ブラウザの設定で外へ送ることがあるので切る */}
              <textarea
                ref={textarea}
                rows={8}
                value={text}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => setText(event.target.value)}
              />
            </label>
            <p className="field-hint">テキストは保存も送信もしません。</p>
            {tooLong && (
              <p role="alert" className="problem">
                テキストが長すぎます（{MAX_PICK_TEXT_LENGTH}文字まで）
              </p>
            )}
          </>
        ) : (
          <>
            <p>反映すると今の進行と置き換わり、固定した押さえ方はすべて外れます。</p>
            <p>コードは鳴らす名前として扱います（カポは変えません）。</p>
            <ol className="import-chords" aria-label="拾ったコード">
              {items.map((item, i) => (
                <li key={item.key} className={item.unreadable === null ? undefined : "unreadable"}>
                  <button
                    type="button"
                    className="import-chord"
                    aria-pressed={item.key === editing}
                    ref={(element) => {
                      if (element) chordButtons.current.set(item.key, element);
                      else chordButtons.current.delete(item.key);
                    }}
                    onClick={() => setEditing(item.key === editing ? null : item.key)}
                  >
                    <span className="import-symbol">{item.unreadable ?? displaySymbol(symbolOf(item.selection))}</span>
                    {item.unreadable !== null && <span className="import-note">読めません</span>}
                  </button>
                  <button type="button" className="import-remove" aria-label={`${i + 1}番目のコードを削除`} onClick={() => remove(i)}>
                    <Icon name="close" />
                  </button>
                </li>
              ))}
            </ol>
            {edited && (
              <div key={edited.key} ref={editorArea} className="import-editor">
                {edited.unreadable !== null && (
                  <>
                    <p>
                      「{edited.unreadable}」は読めません。下で選び直すか、{displaySymbol(symbolOf(edited.selection))} のままにします。
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        change(edited.key, edited.selection);
                        pendingFocus.current = edited.key; // このボタンは消える
                      }}
                    >
                      このコードにする
                    </button>
                  </>
                )}
                <ChordTab selection={edited.selection} onChange={(selection) => change(edited.key, selection)} />
                <ExtrasTab selection={edited.selection} onChange={(selection) => change(edited.key, selection)} />
              </div>
            )}
            {reason !== null && (
              <p role="status" className="problem">
                {reason}
              </p>
            )}
          </>
        )}
        <div className="import-actions">
          {items === null ? (
            <button type="button" className="primary" onClick={read}>
              読み取る
            </button>
          ) : (
            <>
              <button type="button" className="primary" disabled={reason !== null} onClick={() => props.onApply(items.map((item) => item.selection))}>
                反映
              </button>
              <button type="button" onClick={backToText}>
                テキストに戻る
              </button>
            </>
          )}
          <button type="button" onClick={props.onClose}>
            <Icon name="close" />
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
}
