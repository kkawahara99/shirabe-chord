import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./app.tsx";
import { stubMedia } from "./media-stub.ts";

// 貼り付けたテキストからの取り込み（docs/adr/0043）。拾い方そのものはコアの pick-chords.test.ts が守る。

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const renderWide = () => render(<App config={null} />);
function renderNarrow() {
  stubMedia({ narrow: true });
  return render(<App config={null} />);
}

const importButton = () => screen.getByRole("button", { name: "インポート" });
const dialog = () => screen.queryByRole("dialog", { name: "コードをインポート" });
const inDialog = () => within(dialog()!);
const textarea = () => inDialog().getByRole("textbox", { name: "貼り付けるテキスト" }) as HTMLTextAreaElement;
const applyButton = () => inDialog().getByRole("button", { name: "反映" }) as HTMLButtonElement;
const press = (name: string | RegExp) => fireEvent.click(inDialog().getByRole("button", { name }));

/** 開いて、テキストを入れて読み取る。 */
function read(text: string) {
  fireEvent.click(importButton());
  fireEvent.change(textarea(), { target: { value: text } });
  press("読み取る");
}

/** 確認画面のコードのボタン。 */
const found = () => Array.from(dialog()!.querySelectorAll<HTMLButtonElement>("button.import-chord"));
const foundNames = () => found().map((b) => b.querySelector(".import-symbol")!.textContent);
const cardSymbols = () => Array.from(document.querySelectorAll<HTMLButtonElement>("button.step-select")).map((b) => b.dataset.symbol);
const radio = (group: string, name: string) =>
  within(inDialog().getByRole("group", { name: group })).getByRole("radio", { name }) as HTMLInputElement;
const pressedTab = () =>
  within(screen.getByRole("group", { name: "編集の項目" }))
    .getAllByRole("button")
    .find((b) => b.getAttribute("aria-pressed") === "true")?.textContent;

describe("インポートの入口", () => {
  it("幅が広い画面は操作列に「インポート」（図と文字）があり、押すとテキスト欄と「読み取る」が出る", () => {
    renderWide();
    const button = importButton();
    expect(document.querySelector(".score-actions")!.contains(button)).toBe(true);
    expect(button.firstElementChild?.tagName.toLowerCase()).toBe("svg");
    expect(button.textContent).toBe("インポート");
    expect(dialog()).toBeNull();
    fireEvent.click(button);
    expect(textarea()).toBeTruthy();
    expect(inDialog().getByRole("button", { name: "読み取る" })).toBeTruthy();
    expect(document.activeElement).toBe(textarea());
  });

  it("スマホ幅は「インポート」がメニューの中にあり、選ぶとメニューが閉じる。操作列の4操作は増えない", () => {
    stubMedia({ narrow: true });
    // 設定があると「共有する」も出て、4 操作がそろう
    render(<App config={{ cognitoDomain: "https://example.auth.ap-northeast-1.amazoncognito.com", clientId: "client-id", turnstileSiteKey: "site-key" }} />);
    const actions = document.querySelector(".score-actions")!;
    expect([...actions.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"))).toEqual(["印刷", "共有する", "進行を鳴らす", "止める"]);
    expect(screen.queryByRole("button", { name: "インポート" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "メニュー" }));
    expect(screen.getByRole("region", { name: "メニューの項目" }).contains(importButton())).toBe(true);
    expect(importButton().textContent).toBe("インポート");
    fireEvent.click(importButton());
    expect(screen.queryByRole("region", { name: "メニューの項目" })).toBeNull();
    expect(dialog()).not.toBeNull();
  });
});

describe("確認画面", () => {
  it("読み取ると、拾ったコードがボタンで順に並ぶ", () => {
    renderWide();
    read("C  G/B\n歌詞 Am7-5 F♯m");
    expect(foundNames()).toEqual(["C", "G/B", "Am7(♭5)", "F♯m"]);
  });

  it("コードはタップすると選択式で直せ、「×」で消せる", () => {
    renderWide();
    read("C Am F");
    expect(inDialog().queryByRole("group", { name: "根音の音名" })).toBeNull();
    fireEvent.click(found()[1]!);
    expect(radio("根音の音名", "A").checked).toBe(true);
    fireEvent.click(radio("根音の音名", "D"));
    fireEvent.click(radio("ベース音の音名", "F"));
    expect(foundNames()).toEqual(["C", "Dm/F", "F"]);
    fireEvent.click(found()[1]!); // もう一度押すと閉じる
    expect(inDialog().queryByRole("group", { name: "根音の音名" })).toBeNull();
    press("1番目のコードを削除");
    expect(foundNames()).toEqual(["Dm/F", "F"]);
  });

  it("読めない候補は見た目と文言で区別し、開くと根音の三和音が入っている。直すと読めるコードになる", () => {
    renderWide();
    read("C Bb7alt Cm11");
    const [ok, unreadable] = found();
    expect(ok!.textContent).not.toContain("読めません");
    expect(unreadable!.textContent).toContain("読めません");
    expect(unreadable!.closest("li")!.classList.contains("unreadable")).toBe(true);
    expect(foundNames()).toEqual(["C", "Bb7alt", "Cm11"]); // 書かれた形のまま
    fireEvent.click(unreadable!);
    expect(radio("根音の音名", "B").checked).toBe(true);
    expect(radio("根音の変化記号", "♭").checked).toBe(true);
    expect(radio("種類", "M").checked).toBe(true);
    expect(radio("ベース音の音名", "なし").checked).toBe(true);
    fireEvent.click(radio("種類", "7")); // 直すと読めるコードになる
    expect(foundNames()).toEqual(["C", "B♭7", "Cm11"]);
    expect(found()[1]!.textContent).not.toContain("読めません");
    // 初期値（三和音）のままでよいときは、ボタンで確定する
    fireEvent.click(found()[2]!);
    press("このコードにする");
    expect(foundNames()).toEqual(["C", "B♭7", "C"]);
    expect(applyButton().disabled).toBe(false);
  });

  it("確認画面の選択と編集パネルの選択は干渉しない", () => {
    renderWide();
    const panel = screen.getByRole("region", { name: /番目のコードを編集$/ });
    const panelRoot = () => within(panel).getByRole("radio", { name: "C", hidden: true }) as HTMLInputElement;
    expect(panelRoot().checked).toBe(true);
    read("G7");
    fireEvent.click(found()[0]!);
    expect(radio("根音の音名", "G").checked).toBe(true);
    expect(panelRoot().checked).toBe(true); // 同じ name なら、ここが外れる
    const names = (root: Element) => [...root.querySelectorAll<HTMLInputElement>("input[type=radio]")].map((i) => i.name);
    expect(names(dialog()!).filter((n) => names(panel).includes(n))).toEqual([]);
  });

  it("読めない候補が残る・0個・65個以上では「反映」が押せず理由が出る（64個は押せる）", () => {
    renderWide();
    read("C C7alt");
    expect(applyButton().disabled).toBe(true);
    expect(inDialog().getByText(/読めないコードがあります/)).toBeTruthy();
    press("2番目のコードを削除");
    expect(applyButton().disabled).toBe(false);
    press("1番目のコードを削除");
    expect(applyButton().disabled).toBe(true);
    expect(inDialog().getByText("コードがありません")).toBeTruthy();
    press("テキストに戻る");
    fireEvent.change(textarea(), { target: { value: "C ".repeat(65) } });
    press("読み取る");
    expect(applyButton().disabled).toBe(true);
    expect(inDialog().getByText(/64個まで/)).toBeTruthy();
    press("65番目のコードを削除");
    expect(applyButton().disabled).toBe(false);
  });

  it("確認画面に、固定が外れることと、記号を鳴らす名前として扱うことを出す", () => {
    renderWide();
    read("C");
    expect(inDialog().getByText(/固定した押さえ方はすべて外れます/)).toBeTruthy();
    expect(inDialog().getByText(/鳴らす名前として扱います/)).toBeTruthy();
  });
});

describe("反映と取りやめ", () => {
  const pinSecond = () => {
    fireEvent.click(document.querySelectorAll<HTMLButtonElement>("button.step-select")[1]!);
    fireEvent.click(screen.getByRole("button", { name: "押さえ方" }));
    fireEvent.click(document.querySelector<HTMLButtonElement>("button.shape-select")!);
  };

  it("反映すると進行が置き換わり、固定はすべて外れ、カポは変わらない", () => {
    renderWide();
    fireEvent.change(screen.getByRole("combobox", { name: "カポ" }), { target: { value: "2" } });
    pinSecond();
    expect(document.querySelector(".step-pinned")).not.toBeNull();
    read("D A Bm G");
    press("反映");
    expect(dialog()).toBeNull();
    expect(cardSymbols()).toEqual(["D", "A", "Bm", "G"]);
    expect(document.querySelector(".step-pinned")).toBeNull();
    expect((screen.getByRole("combobox", { name: "カポ" }) as HTMLSelectElement).value).toBe("2");
  });

  it("反映後は1番目の「コード」タブになる。パネルは幅が広ければ開く", () => {
    renderWide();
    pinSecond();
    fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
    read("D A");
    press("反映");
    expect(screen.getByRole("region", { name: "1番目のコードを編集" })).toBeTruthy();
    expect(pressedTab()).toBe("コード");
  });

  it("反映すると、手で開いた「ほかの種類」は閉じる（同じ番号でもコードは替わる）", () => {
    renderWide();
    const more = () => screen.getByRole("button", { name: "ほかの種類" });
    fireEvent.click(more());
    expect(more().getAttribute("aria-expanded")).toBe("true");
    read("D A");
    press("反映");
    expect(more().getAttribute("aria-expanded")).toBe("false");
  });

  it("反映しても、ブラウザの履歴は増えない", () => {
    const push = vi.spyOn(window.history, "pushState");
    renderWide();
    read("D A");
    press("反映");
    expect(push).not.toHaveBeenCalled();
  });

  it("スマホ幅では、反映してもパネルを開かない", () => {
    renderNarrow();
    fireEvent.click(screen.getByRole("button", { name: "メニュー" }));
    read("D A");
    press("反映");
    expect(cardSymbols()).toEqual(["D", "A"]);
    expect(screen.queryByRole("region", { name: "コードの編集" })).toBeNull();
  });

  it.each([
    ["閉じる", () => press("閉じる")],
    ["Esc", () => fireEvent.keyDown(dialog()!, { key: "Escape" })],
  ])("%s は進行を変えず、開き直すとテキスト欄は空", (_name, leave) => {
    renderWide();
    read("D A");
    leave();
    expect(dialog()).toBeNull();
    expect(cardSymbols()).toEqual(["C", "Am", "F", "G7"]);
    fireEvent.click(importButton());
    expect(textarea().value).toBe("");
  });

  it("変換中の Esc では閉じない", () => {
    renderWide();
    fireEvent.click(importButton());
    fireEvent.keyDown(textarea(), { key: "Escape", isComposing: true });
    expect(dialog()).not.toBeNull();
  });

  it("10000文字を超えるテキストは、理由を出して切り詰めない", () => {
    renderWide();
    const text = "C".padEnd(10001, " ");
    fireEvent.click(importButton());
    fireEvent.change(textarea(), { target: { value: text } });
    press("読み取る");
    expect(inDialog().getByRole("alert").textContent).toContain("10000文字まで");
    expect(textarea().value).toBe(text);
    expect(textarea().maxLength).toBe(-1);
  });

  it("貼り付けたテキストは保存も送信もしない", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    renderWide();
    read("ひみつの歌詞 C Am");
    press("反映");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(setItem.mock.calls.filter(([, value]) => value.includes("ひみつ"))).toEqual([]);
    expect(window.location.href).not.toContain("%E3%81%B2"); // 「ひ」
    fireEvent.click(importButton());
    const box = textarea();
    expect(box.getAttribute("spellcheck")).toBe("false"); // 拡張スペルチェックで外へ送られないように
    expect(box.getAttribute("autocomplete")).toBe("off");
  });

  it("開いている間は後ろの画面を操作できず、閉じると入口へフォーカスが戻る", () => {
    renderWide();
    fireEvent.click(importButton());
    expect(document.querySelector(".app")!.hasAttribute("inert")).toBe(true);
    press("閉じる");
    expect(document.querySelector(".app")!.hasAttribute("inert")).toBe(false);
    expect(document.activeElement).toBe(importButton());
  });

  it("スマホ幅では、閉じるとメニューのボタンへフォーカスが戻る", () => {
    renderNarrow();
    fireEvent.click(screen.getByRole("button", { name: "メニュー" }));
    fireEvent.click(importButton());
    press("閉じる");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "メニュー" }));
  });
});
