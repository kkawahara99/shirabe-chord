import type { SharedScore } from "@shirabe-chord/core";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./app.tsx";
import type { AuthConfig } from "./auth-config.ts";
import { beginLogin, logoutUrl, storeToken } from "./login.ts";
import { NARROW_QUERY, stubMedia } from "./media-stub.ts";
import css from "./style.css?raw";

// 幅 1024px 未満（スマホ幅）の画面。配置と高さは jsdom で測れないので、CSS は文字列で、見た目は人が確かめる（docs/adr/0042）。

const CONFIG: AuthConfig = {
  cognitoDomain: "https://example.auth.ap-northeast-1.amazoncognito.com",
  clientId: "client-id",
  turnstileSiteKey: "site-key",
};
const ORIGIN = window.location.origin;
const ID = "AbCdEfGhIjKlMnOpQrSt-_";
const SCORE: SharedScore = {
  title: "朝の曲",
  note: "",
  displayName: "作曲者",
  capo: 0,
  chords: [{ symbol: "D", voicing: [null, null, 0, 2, 3, 2] }],
};

let now = 0;
beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  // /mine と /s/<ID> が呼ぶ API。ことわりがなければ失敗させておく
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  Reflect.deleteProperty(window, "turnstile");
  document.documentElement.removeAttribute("data-theme");
  window.history.replaceState(null, "", "/");
});

const at = (path: string) => window.history.replaceState(null, "", path);
const goToSpy = () => vi.fn<(url: string) => void>();
function renderNarrow(options: { config?: AuthConfig | null; loggedIn?: boolean; goTo?: (url: string) => void } = {}) {
  const media = stubMedia({ narrow: true });
  if (options.loggedIn) storeToken(sessionStorage, "secret-access-token");
  const view = render(<App config={options.config === undefined ? null : options.config} goTo={options.goTo} />);
  return { media, view };
}

const header = () => document.querySelector(".site-header")!;
const menuButton = () => screen.getByRole("button", { name: "メニュー" });
const menu = () => screen.queryByRole("region", { name: "メニューの項目" });
const openMenu = () => fireEvent.click(menuButton());
const inMenu = () => within(screen.getByRole("region", { name: "メニューの項目" }));
const expanded = () => menuButton().getAttribute("aria-expanded");
const editor = () => screen.queryByRole("region", { name: "コードの編集" });
const handle = () => screen.getByRole("button", { name: "編集を閉じる" });
const cards = () => Array.from(document.querySelectorAll<HTMLElement>(".steps > .step"));
const cardButtons = () => cards().flatMap((card) => Array.from(card.querySelectorAll<HTMLButtonElement>("button.step-select")));
const pressedTab = () => within(screen.getByRole("group", { name: "編集の項目" })).getAllByRole("button").find((b) => b.getAttribute("aria-pressed") === "true")?.textContent;
const handButton = () => screen.getByRole("button", { name: /^手の位置：/ });
const addChord = () => fireEvent.click(screen.getByRole("button", { name: "コードを追加" }));
const key = (target: Element, name: string) => fireEvent.keyDown(target, { key: name });

describe("幅の判定と出し分け", () => {
  it("matchMedia が無い環境（jsdom）は幅 1024px 以上として扱う。カポ・手の位置・フッター・開いた編集パネルが出て、ハンバーガーは出ない", () => {
    render(<App config={null} />);
    expect(screen.getByRole("combobox", { name: "カポ" })).toBeTruthy();
    expect(handButton()).toBeTruthy();
    expect(document.querySelector(".site-footer")).not.toBeNull();
    expect(screen.getByRole("region", { name: /番目のコードを編集$/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "メニュー" })).toBeNull();
  });

  it("matchMedia はあっても addEventListener が無い環境も、幅 1024px 以上として扱う", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: true, media: query }));
    render(<App config={null} />);
    expect(screen.queryByRole("button", { name: "メニュー" })).toBeNull();
    expect(screen.getByRole("region", { name: /番目のコードを編集$/ })).toBeTruthy();
  });

  it("幅の問い合わせは screen and (max-width: 1023.98px)（印刷では幅 1024px 以上の部品を使う）", () => {
    const { media } = renderNarrow();
    expect(media.queries).toContain(NARROW_QUERY);
    expect(NARROW_QUERY).toBe("screen and (max-width: 1023.98px)");
  });

  it("スマホ幅のヘッダーは、タイトルとハンバーガーだけ。カポ・手の位置・ライト/ダーク・ログインはメニューを開くまで DOM に無く、フッターも無い", () => {
    renderNarrow({ config: CONFIG });
    expect([...header().children].map((e) => e.className)).toEqual(["site-title", "menu-button"]);
    expect(within(header() as HTMLElement).getByRole("heading", { name: "Shirabeコード" })).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "カポ" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^手の位置：/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /にする$/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Google でログイン" })).toBeNull();
    expect(document.querySelector(".site-footer")).toBeNull();
  });

  it("表示中に幅が変わると部品の出し分けだけが追従し、編集パネルの開閉は保たれる", () => {
    const { media } = renderNarrow();
    fireEvent.click(cardButtons()[1]!); // 開く
    media.setNarrow(false);
    expect(screen.queryByRole("button", { name: "メニュー" })).toBeNull();
    expect(screen.getByRole("combobox", { name: "カポ" })).toBeTruthy();
    expect(screen.getByRole("region", { name: /番目のコードを編集$/ })).toBeTruthy(); // 開いたまま
    media.setNarrow(true);
    expect(editor()).not.toBeNull();
    fireEvent.click(handle()); // 閉じる
    media.setNarrow(false);
    expect(screen.getByRole("button", { name: "編集を開く" })).toBeTruthy(); // 閉じたまま
    expect(screen.queryByRole("region", { name: /番目のコードを編集$/ })).toBeNull();
  });
});

describe("ハンバーガーのメニュー", () => {
  it("名前は「メニュー」で、押すと aria-expanded が変わる。中身は role=menu でないふつうの領域", () => {
    renderNarrow();
    expect(expanded()).toBe("false");
    expect(menu()).toBeNull();
    openMenu();
    expect(expanded()).toBe("true");
    expect(menu()).not.toBeNull();
    expect(screen.queryByRole("menu")).toBeNull();
    openMenu();
    expect(expanded()).toBe("false");
    expect(menu()).toBeNull();
  });

  it("トップでは、カポ・手の位置・「選び方」（メニュー内で展開）・ライト/ダーク・ログイン・プライバシーポリシーを含む", () => {
    renderNarrow({ config: CONFIG });
    openMenu();
    expect(inMenu().getByRole("combobox", { name: "カポ" })).toBeTruthy();
    expect(inMenu().getByRole("button", { name: "手の位置：おまかせ" })).toBeTruthy();
    const how = inMenu().getByRole("region", { name: "押さえ方の選び方" });
    expect(how.querySelector("details > summary")?.textContent).toBe("選び方");
    expect(inMenu().getByRole("button", { name: "ダークにする" })).toBeTruthy();
    expect(inMenu().getByRole("button", { name: "Google でログイン" })).toBeTruthy();
    expect(inMenu().getByRole("link", { name: "プライバシーポリシー" }).getAttribute("href")).toBe("/privacy.html");
  });

  it("config が無いときは、ログインとプライバシーポリシーを含まない", () => {
    renderNarrow({ config: null });
    openMenu();
    expect(inMenu().queryByRole("button", { name: "Google でログイン" })).toBeNull();
    expect(inMenu().queryByRole("link", { name: "プライバシーポリシー" })).toBeNull();
    expect(inMenu().getByRole("button", { name: "ダークにする" })).toBeTruthy();
  });

  it.each([["/mine"], [`/s/${ID}`]])("%s では、ヘッダーはトップと同じ形で、メニューはライト/ダーク・ログイン・プライバシーポリシーだけ", (path) => {
    at(path);
    renderNarrow({ config: CONFIG });
    expect([...header().children].map((e) => e.className)).toEqual(["site-title", "menu-button"]);
    openMenu();
    expect(inMenu().queryByRole("combobox", { name: "カポ" })).toBeNull();
    expect(inMenu().queryByRole("button", { name: /^手の位置：/ })).toBeNull();
    expect(inMenu().queryByRole("region", { name: "押さえ方の選び方" })).toBeNull();
    expect(inMenu().getByRole("button", { name: "ダークにする" })).toBeTruthy();
    expect(inMenu().getByRole("button", { name: "Google でログイン" })).toBeTruthy();
    expect(inMenu().getByRole("link", { name: "プライバシーポリシー" })).toBeTruthy();
  });

  it("ログイン済みなら、入れ子のメニューにせず「共有した譜面」「ログアウト」を平らに並べる", () => {
    renderNarrow({ config: CONFIG, loggedIn: true });
    expect(screen.queryByRole("button", { name: "アカウントのメニュー" })).toBeNull();
    openMenu();
    expect(inMenu().getByRole("button", { name: "共有した譜面" })).toBeTruthy();
    expect(inMenu().getByRole("button", { name: "ログアウト" })).toBeTruthy();
    expect(inMenu().queryByRole("button", { name: "Google でログイン" })).toBeNull();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.queryByRole("menuitem")).toBeNull();
  });

  it("メニューの外を押すと閉じる。中を押しても閉じない", () => {
    renderNarrow();
    openMenu();
    fireEvent.pointerDown(inMenu().getByRole("combobox", { name: "カポ" }));
    expect(expanded()).toBe("true");
    fireEvent.pointerDown(document.body);
    expect(expanded()).toBe("false");
  });

  it("Esc で閉じ、フォーカスはハンバーガーのボタンへ戻る", () => {
    renderNarrow();
    openMenu();
    inMenu().getByRole("combobox", { name: "カポ" }).focus();
    key(document.activeElement!, "Escape");
    expect(expanded()).toBe("false");
    expect(document.activeElement).toBe(menuButton());
  });

  it("「手の位置」を選ぶと、メニューを閉じ、編集パネルを開いて「押さえ方」タブにし、フォーカスをつまみへ移す", () => {
    renderNarrow();
    openMenu();
    fireEvent.click(inMenu().getByRole("button", { name: /^手の位置：/ }));
    expect(expanded()).toBe("false");
    expect(editor()).not.toBeNull();
    expect(pressedTab()).toBe("押さえ方");
    expect(document.activeElement).toBe(handle());
  });

  it("「共有した譜面」を選ぶと、メニューを閉じて一覧へ移り、フォーカスはハンバーガーのボタンへ戻る", () => {
    renderNarrow({ config: CONFIG, loggedIn: true });
    openMenu();
    fireEvent.click(inMenu().getByRole("button", { name: "共有した譜面" }));
    expect(window.location.pathname).toBe("/mine");
    expect(expanded()).toBe("false");
    expect(document.activeElement).toBe(menuButton());
  });

  it("「ログアウト」を選ぶと、メニューを閉じて、ログアウトの URL へ移る", () => {
    const goTo = goToSpy();
    renderNarrow({ config: CONFIG, loggedIn: true, goTo });
    openMenu();
    fireEvent.click(inMenu().getByRole("button", { name: "ログアウト" }));
    expect(expanded()).toBe("false");
    expect(document.activeElement).toBe(menuButton());
    expect(goTo).toHaveBeenCalledWith(logoutUrl(CONFIG, ORIGIN));
  });

  it("「Google でログイン」を選ぶと、メニューを閉じて、ログインへ移る", async () => {
    const goTo = goToSpy();
    renderNarrow({ config: CONFIG, goTo });
    openMenu();
    fireEvent.click(inMenu().getByRole("button", { name: "Google でログイン" }));
    expect(expanded()).toBe("false");
    expect(document.activeElement).toBe(menuButton());
    await waitFor(() => expect(goTo).toHaveBeenCalledTimes(1));
  });

  it("「プライバシーポリシー」を選ぶと、メニューを閉じる", () => {
    renderNarrow({ config: CONFIG });
    document.addEventListener("click", (event) => event.preventDefault(), { once: true }); // jsdom は画面の移動を実装していない
    openMenu();
    fireEvent.click(inMenu().getByRole("link", { name: "プライバシーポリシー" }));
    expect(expanded()).toBe("false");
    expect(document.activeElement).toBe(menuButton());
  });

  it("カポの選択・ライト/ダーク・「選び方」は、メニューを開いたままにする", () => {
    renderNarrow();
    openMenu();
    fireEvent.change(inMenu().getByRole("combobox", { name: "カポ" }), { target: { value: "3" } });
    expect(expanded()).toBe("true");
    expect((inMenu().getByRole("combobox", { name: "カポ" }) as HTMLSelectElement).value).toBe("3");
    fireEvent.click(inMenu().getByRole("button", { name: "ダークにする" }));
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(expanded()).toBe("true");
    fireEvent.click(inMenu().getByText("選び方"));
    expect(expanded()).toBe("true");
    expect(menu()).not.toBeNull();
  });

  it("幅が広がるとメニューは消え、幅がまた狭くなっても開いたままにならない", () => {
    const { media } = renderNarrow();
    openMenu();
    media.setNarrow(false);
    media.setNarrow(true);
    expect(expanded()).toBe("false");
    expect(menu()).toBeNull();
  });

  it("共有ダイアログが開くと、メニューは閉じる（キーボードで開いたまま共有へ移れても、重ならない）", () => {
    window.turnstile = { render: vi.fn(() => "w"), reset: vi.fn(), remove: vi.fn() };
    storeToken(sessionStorage, "secret-access-token");
    renderNarrow({ config: CONFIG });
    openMenu();
    fireEvent.click(screen.getByRole("button", { name: "共有する" })); // pointerdown を伴わない押し方（キーボード）
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(expanded()).toBe("false");
  });

  it("ログインの通知は、メニューの開閉に関係なくヘッダーの直下に出る（スマホ幅では .auth-area の外）。幅 1024px 以上は今のまま .auth-area の中", async () => {
    await beginLogin(CONFIG, sessionStorage, ORIGIN);
    at("/?error=access_denied");
    renderNarrow({ config: CONFIG });
    const notice = await screen.findByRole("status");
    expect(notice.textContent).toMatch(/ログインできませんでした/);
    expect(notice.closest(".auth-area")).toBeNull();
    expect(header().nextElementSibling).toBe(notice);
    expect(expanded()).toBe("false"); // メニューは閉じたまま
    openMenu();
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(header().nextElementSibling).toBe(notice);
  });

  it("幅 1024px 以上では、通知は今までどおりヘッダーの .auth-area の中に出る", async () => {
    await beginLogin(CONFIG, sessionStorage, ORIGIN);
    at("/?error=access_denied");
    stubMedia({ narrow: false });
    render(<App config={CONFIG} />);
    const notice = await screen.findByRole("status");
    expect(notice.closest(".auth-area")).not.toBeNull();
  });
});

describe("編集パネル（スマホ幅）", () => {
  it("最初は閉じていて、見出し・タブ・つまみ・「編集を開く」の帯のどれも出さない", () => {
    renderNarrow();
    expect(editor()).toBeNull();
    expect(screen.queryByRole("group", { name: "編集の項目" })).toBeNull();
    expect(screen.queryByRole("button", { name: "編集を閉じる" })).toBeNull();
    expect(screen.queryByRole("button", { name: "編集を開く" })).toBeNull();
    expect(document.querySelector(".panel")!.textContent).toBe("");
    expect(cardButtons().every((b) => b.getAttribute("aria-pressed") === "false")).toBe(true);
  });

  it("カード・「コードを追加」・メニューの「手の位置」で開く", () => {
    renderNarrow();
    fireEvent.click(cardButtons()[1]!);
    expect(editor()!.querySelector("h2")!.textContent).toBe("Am");
    fireEvent.click(handle());
    expect(editor()).toBeNull();
    addChord();
    expect(editor()!.querySelector("h2")!.textContent).toBe("C");
    fireEvent.click(handle());
    openMenu();
    fireEvent.click(inMenu().getByRole("button", { name: /^手の位置：/ }));
    expect(editor()).not.toBeNull();
  });

  it("開いたとき、選択中のカードを見える位置へスクロールする。scrollIntoView が無い環境では呼ばない", () => {
    renderNarrow();
    fireEvent.click(cardButtons()[1]!); // scrollIntoView が無い（jsdom）。呼ばれず、例外にもならない
    expect(editor()).not.toBeNull();
    fireEvent.click(handle());

    const scroll = vi.fn();
    Object.defineProperty(Element.prototype, "scrollIntoView", { value: scroll, configurable: true });
    fireEvent.click(cardButtons()[2]!);
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.contexts[0]).toBe(cards()[2]);
    expect(scroll).toHaveBeenCalledWith({ block: "nearest" });
  });

  it("見出しはコードの記号だけ（「n番目のコードを編集」ではない）で、「閉じる」ボタンは無い", () => {
    renderNarrow();
    fireEvent.click(cardButtons()[0]!);
    expect(screen.queryByRole("heading", { name: /番目のコードを編集/ })).toBeNull();
    expect(within(editor()!).getByRole("heading").textContent).toBe("C");
    expect(screen.queryByRole("button", { name: "閉じる" })).toBeNull();
  });

  describe("共有ページの「この譜面を編集する」", () => {
    const edit = async (narrow: boolean) => {
      stubMedia({ narrow });
      at(`/s/${ID}`);
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ score: SCORE, createdAt: "2026-11-07T09:00:00.000Z" }), { status: 200 })));
      render(<App config={CONFIG} />);
      await screen.findByText("朝の曲");
      fireEvent.click(screen.getByRole("button", { name: "この譜面を編集する" }));
      expect(window.location.pathname).toBe("/");
      expect(cardButtons().map((b) => b.dataset.symbol)).toEqual(["D"]);
    };

    it("スマホ幅では、取り込んでも編集パネルを開かない", async () => {
      await edit(true);
      expect(editor()).toBeNull();
    });

    it("幅 1024px 以上では、今までどおり開く", async () => {
      await edit(false);
      expect(screen.getByRole("region", { name: /番目のコードを編集$/ })).toBeTruthy();
    });
  });

  it("DOM の順はヘッダー → 編集パネル → 譜面のまま。譜面の下に出すのは CSS の order で、重ねない", () => {
    renderNarrow();
    const body = document.querySelector(".body")!;
    expect([...body.children].map((e) => e.className.split(" ")[0])).toEqual(["panel", "score"]);
    expect(document.querySelector(".app")!.firstElementChild).toBe(header());
    expect(css).toMatch(/\.panel \{[^}]*order:\s*2/);
    expect(css).toMatch(/\.score \{\s*order:\s*1/);
    expect(narrowRule(".panel")).not.toMatch(/position:\s*(absolute|fixed)/);
  });
});

/** つまみ（`.sheet-handle`）から始めるポインターの動き。座標は y の下向きが正。 */
type Move = { dy: number; at: number; dx?: number };
function drag(target: Element, moves: Move[], options: { cancel?: boolean } = {}) {
  const y0 = 400;
  const x0 = 100;
  now = 0;
  fireEvent.pointerDown(target, { pointerId: 1, button: 0, clientX: x0, clientY: y0 });
  for (const move of moves) {
    now = move.at;
    fireEvent.pointerMove(target, { pointerId: 1, clientX: x0 + (move.dx ?? 0), clientY: y0 + move.dy });
  }
  const last = moves[moves.length - 1]!;
  now = last.at;
  if (options.cancel) fireEvent.pointerCancel(target, { pointerId: 1 });
  fireEvent.pointerUp(target, { pointerId: 1, clientX: x0 + (last.dx ?? 0), clientY: y0 + last.dy });
}

describe("編集パネルの閉じ方（スマホ幅）", () => {
  const openEditor = (index = 1) => {
    renderNarrow({ config: CONFIG });
    fireEvent.click(cardButtons()[index]!);
    expect(editor()).not.toBeNull();
  };

  it("つまみは button で aria-label は「編集を閉じる」。移動が 8px 未満のタップで閉じ、フォーカスは選択中のカードへ移る", () => {
    openEditor(2);
    expect(handle().tagName).toBe("BUTTON");
    now = 0;
    fireEvent.pointerDown(handle(), { pointerId: 1, button: 0, clientX: 100, clientY: 400 });
    fireEvent.pointerUp(handle(), { pointerId: 1, clientX: 100, clientY: 407 }); // 7px
    fireEvent.click(handle());
    expect(editor()).toBeNull();
    expect(document.activeElement).toBe(cardButtons()[2]);
  });

  it("キーボードで押したとき（ポインターの動き無し）も閉じる", () => {
    openEditor(0);
    fireEvent.click(handle());
    expect(editor()).toBeNull();
  });

  it("下へ 64px 以上ドラッグして離すと、ゆっくりでも閉じる。63px のゆっくりなら閉じない", () => {
    openEditor();
    drag(handle(), [{ dy: 63, at: 2000 }]);
    fireEvent.click(handle());
    expect(editor()).not.toBeNull();
    drag(handle(), [{ dy: 64, at: 2000 }]);
    expect(editor()).toBeNull();
  });

  it("24px 以上動き、離す直前の 100ms の速さが 0.5px/ms 以上なら閉じる。0.4px/ms なら閉じない。24px に届かなければ速くても閉じない", () => {
    openEditor();
    drag(handle(), [{ dy: 24, at: 60 }]); // 0.4px/ms
    expect(editor()).not.toBeNull();
    drag(handle(), [{ dy: 23, at: 10 }]); // 速いが 24px に届かない
    expect(editor()).not.toBeNull();
    drag(handle(), [{ dy: 24, at: 40 }]); // 0.6px/ms
    expect(editor()).toBeNull();
  });

  it("速さは離す直前の 100ms で測る。ゆっくり動かして最後だけ速ければ閉じ、最初だけ速くて最後は止まっていれば閉じない", () => {
    openEditor();
    drag(handle(), [{ dy: 40, at: 40 }, { dy: 40, at: 600 }, { dy: 40, at: 1000 }]);
    expect(editor()).not.toBeNull();
    drag(handle(), [{ dy: 10, at: 900 }, { dy: 40, at: 950 }]); // 最後の 50ms で 30px
    expect(editor()).toBeNull();
  });

  it("上向きや横向きのドラッグでは閉じない", () => {
    openEditor();
    drag(handle(), [{ dy: -100, at: 20 }]);
    expect(editor()).not.toBeNull();
    drag(handle(), [{ dy: 10, dx: 200, at: 20 }]);
    expect(editor()).not.toBeNull();
  });

  it("8px 以上動いて閉じる距離に届かなかったときは、離した位置の click でも閉じない", () => {
    openEditor();
    drag(handle(), [{ dy: 40, at: 2000 }]);
    fireEvent.click(handle());
    expect(editor()).not.toBeNull();
    // 次のタップは、前のドラッグの影響を受けず閉じる
    now = 0;
    fireEvent.pointerDown(handle(), { pointerId: 1, button: 0, clientX: 100, clientY: 400 });
    fireEvent.pointerUp(handle(), { pointerId: 1, clientX: 100, clientY: 400 });
    fireEvent.click(handle());
    expect(editor()).toBeNull();
  });

  it("pointercancel では閉じず、状態を捨てる（そのあとの pointerup でも閉じない）", () => {
    openEditor();
    drag(handle(), [{ dy: 100, at: 20 }], { cancel: true });
    expect(editor()).not.toBeNull();
  });

  it("つまみ以外（.tab-body を含むパネル内のどこでも）の下向きのなぞりでは、閉じない", () => {
    openEditor();
    const panel = document.querySelector(".panel")!;
    for (const target of [panel.querySelector(".tab-body")!, within(editor()!).getByRole("heading"), panel.querySelector(".tabs")!, panel]) {
      drag(target, [{ dy: 200, at: 20 }]);
      expect(editor()).not.toBeNull();
    }
  });

  it("つまみには touch-action: none が付く（付けないと実機でブラウザがなぞりを横取りして pointercancel になる）", () => {
    expect(narrowRule("button.sheet-handle")).toMatch(/touch-action:\s*none/);
  });

  describe("Esc", () => {
    it("フォーカスがパネルの中にあるときは、パネルを閉じ、フォーカスは選択中のカードへ移る", () => {
      openEditor(1);
      handle().focus();
      key(handle(), "Escape");
      expect(editor()).toBeNull();
      expect(document.activeElement).toBe(cardButtons()[1]);
    });

    it("フォーカスがパネルの外にあるときは、閉じない", () => {
      openEditor(1);
      cardButtons()[0]!.focus();
      key(cardButtons()[0]!, "Escape");
      key(document.body, "Escape");
      expect(editor()).not.toBeNull();
    });

    it("メニューが開いているときは、メニューだけを閉じる（フォーカスがパネルの中でも、パネルは閉じない）", () => {
      openEditor(1);
      handle().focus();
      openMenu();
      key(handle(), "Escape");
      expect(expanded()).toBe("false");
      expect(editor()).not.toBeNull();
      key(handle(), "Escape"); // もう一度押すと、パネルが閉じる
      expect(editor()).toBeNull();
    });

    it("共有ダイアログが開いている間は、パネルを閉じない。ダイアログを閉じると、フォーカスは共有のボタンへ戻る", () => {
      window.turnstile = { render: vi.fn(() => "w"), reset: vi.fn(), remove: vi.fn() };
      storeToken(sessionStorage, "secret-access-token");
      openEditor(1);
      fireEvent.click(screen.getByRole("button", { name: "共有する" }));
      expect(screen.getByRole("dialog")).toBeTruthy();
      key(handle(), "Escape"); // パネルの中で押されても（実際にはダイアログにフォーカスがあるが）、パネルは閉じない
      expect(screen.queryByRole("dialog")).toBeNull(); // ダイアログだけが閉じる
      expect(editor()).not.toBeNull();
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "共有する" }));
    });

    it("幅 1024px 以上では、Esc でパネルを閉じない（今までどおり）", () => {
      stubMedia({ narrow: false });
      render(<App config={null} />);
      const region = screen.getByRole("region", { name: /番目のコードを編集$/ });
      key(region, "Escape");
      expect(screen.getByRole("region", { name: /番目のコードを編集$/ })).toBeTruthy();
    });
  });
});

describe("譜面の上の操作部（スマホ幅）", () => {
  const NAMES = ["印刷", "共有する", "進行を鳴らす", "止める"];

  it("印刷・共有・再生・止めるはアイコンだけで、aria-label は今のボタン名のまま", () => {
    renderNarrow({ config: CONFIG });
    for (const name of NAMES) {
      const button = screen.getByRole("button", { name });
      expect(button.textContent).toBe("");
      expect(button.getAttribute("aria-label")).toBe(name);
      expect(button.getAttribute("title")).toBe(name); // マウスの利用者にも名前が伝わるように
      expect(button.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    }
  });

  it("幅 1024px 以上では、今までどおり文字つき", () => {
    stubMedia({ narrow: false });
    render(<App config={CONFIG} />);
    for (const name of NAMES) expect(screen.getByRole("button", { name }).textContent).toBe(name);
  });

  it.each([[null], [CONFIG]])("テンポとループは、改行して 2 段目に置く（config: %o）。幅 1024px 以上には改行を入れない", (config) => {
    renderNarrow({ config });
    const actions = document.querySelector(".score-actions")!;
    const order = [...actions.children].map((e) => e.className || e.tagName);
    expect(order.indexOf("score-actions-break")).toBeGreaterThan(-1);
    expect(order.indexOf("score-actions-break")).toBeLessThan(order.indexOf("tempo"));
    expect(order.indexOf("score-actions-break")).toBeGreaterThan(order.lastIndexOf("BUTTON"));
    expect(narrowRule(".score-actions-break")).toMatch(/flex-basis:\s*100%/);
  });

  it("幅 1024px 以上には、改行の要素が無い", () => {
    stubMedia({ narrow: false });
    render(<App config={null} />);
    expect(document.querySelector(".score-actions-break")).toBeNull();
  });
});

/** `@media <prelude> { ... }` の中身（入れ子の波括弧を数えて切り出す）。 */
function mediaBlocks(prelude: string): string[] {
  const blocks: string[] = [];
  let from = 0;
  for (;;) {
    const start = css.indexOf(`@media ${prelude} {`, from);
    if (start < 0) return blocks;
    const open = css.indexOf("{", start);
    let depth = 0;
    let end = open;
    for (; end < css.length; end++) {
      if (css[end] === "{") depth++;
      if (css[end] === "}" && --depth === 0) break;
    }
    blocks.push(css.slice(open + 1, end));
    from = end;
  }
}
const NARROW_PRELUDE = "screen and (max-width: 1023.98px)";
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** スマホ幅の新しいブロックの中の、`selector` だけの規則の中身。 */
function narrowRule(selector: string): string {
  const [block] = mediaBlocks(NARROW_PRELUDE).map((text) => text.replace(/,\s+/g, ", ")); // 複数行の選択子の一覧を 1 行にそろえる
  return new RegExp(`(?:^|\\n)\\s*${escapeRegExp(selector)} \\{([^}]*)\\}`).exec(block ?? "")?.[1] ?? "";
}

describe("style.css（スマホ幅）", () => {
  it("メニューは、画面に収まる範囲を上限にし、はみ出したら中をスクロールする", () => {
    expect(narrowRule(".site-menu")).toMatch(/max-height:\s*calc\(100dvh/);
    expect(narrowRule(".site-menu")).toMatch(/overflow-y:\s*auto/);
  });

  it("詰める規則と新しい部品の配置は、すべて @media screen and (max-width: 1023.98px) の中にある。基本のスタイルや印刷には足さない", () => {
    expect(mediaBlocks(NARROW_PRELUDE)).toHaveLength(1);
    // 今の @media (max-width: 1023.98px) より後ろ（セレクタの強さが同じなので、前に置くと 44px が勝つ）
    expect(css.indexOf(`@media ${NARROW_PRELUDE}`)).toBeGreaterThan(css.indexOf("@media (max-width: 1023.98px)"));
    // 新しい部品のクラスは、そのブロックの外（印刷の隠す一覧を除く）に出てこない
    const outside = css.replace(mediaBlocks(NARROW_PRELUDE)[0]!, "");
    const printStart = outside.indexOf("@media print");
    const withoutPrintHide = outside.slice(0, printStart);
    expect(withoutPrintHide).not.toMatch(/menu-button|site-menu|sheet-handle|sheet-grip|auth-notice-bar|score-actions-break/);
  });

  it("ヘッダーの上下の余白は 0.25rem、本文 14px・見出し 16px、ボタンは高さも幅も 40px、タブとチップは 36px", () => {
    expect(narrowRule(".site-header")).toMatch(/padding:\s*0\.25rem 1rem/);
    expect(narrowRule("body")).toMatch(/font-size:\s*0\.875rem/);
    expect(narrowRule("h1, h2, h3")).toMatch(/font-size:\s*1rem/);
    expect(narrowRule("button")).toMatch(/min-height:\s*40px/);
    expect(narrowRule("button")).toMatch(/min-width:\s*40px/);
    expect(narrowRule(".tabs button")).toMatch(/min-height:\s*36px/);
    expect(narrowRule(".choice")).toMatch(/min-height:\s*36px/);
  });

  it("補足は 12px、編集パネル・譜面・カードの内側の余白とカードの間隔は 0.5rem、.step の上の余白は 2.5rem、パネルの高さの上限は画面の 40%", () => {
    expect(narrowRule(".choices legend, .quality-group-title, .step-shape, .out-of-window, .field-hint")).toMatch(/font-size:\s*0\.75rem/);
    expect(narrowRule(".panel")).toMatch(/padding:\s*0 0\.5rem 0\.5rem/);
    expect(narrowRule(".panel")).toMatch(/max-height:\s*40dvh/);
    expect(narrowRule(".score")).toMatch(/padding:\s*0\.5rem/);
    expect(narrowRule(".steps")).toMatch(/gap:\s*0\.5rem/);
    expect(narrowRule(".step")).toMatch(/padding:\s*0\.5rem/);
    expect(narrowRule(".step")).not.toMatch(/padding-top/); // 上段（番号・記号・削除）を 1 行にしたので、削除のボタン分の余白は要らない
  });

  it("カードの上段は 1 行（番号・記号・削除を同じ行に置く）。削除は記号のボタンの ::after の上に重ねる", () => {
    expect(narrowRule(".step")).toMatch(/display:\s*grid/);
    expect(narrowRule(".step > .step-number")).toMatch(/grid-row:\s*1/);
    expect(narrowRule(".step > button.step-select")).toMatch(/grid-row:\s*1/);
    const remove = narrowRule(".step > button.step-remove");
    expect(remove).toMatch(/grid-row:\s*1/);
    expect(remove).toMatch(/position:\s*relative/);
  });

  it("メニューは、ハンバーガーの下に右寄せで開く（左端まで広げない）", () => {
    const rule = narrowRule(".site-menu");
    expect(rule).toMatch(/right:\s*0/);
    expect(rule).not.toMatch(/left:\s*0/);
    expect(rule).toMatch(/width:\s*min\(/);
  });

  it("つまみは、パネル上端の幅いっぱいの高さ 24px の帯で、押す範囲は 24px 未満にならない", () => {
    const rule = narrowRule("button.sheet-handle");
    expect(rule).toMatch(/height:\s*24px/);
    expect(rule).toMatch(/min-height:\s*24px/);
    expect(rule).toMatch(/width:\s*calc\(100% \+ 1rem\)/);
  });

  it("印刷では、ハンバーガー・メニュー・つまみ・ヘッダー直下の通知を隠す（アイコン付きボタンの display に負けないよう、種類まで書く）", () => {
    const start = css.indexOf("@media print");
    const open = css.indexOf("{", start);
    const print = css.slice(open + 1);
    const hidden = print.match(/([^{}]+)\{\s*display:\s*none;?\s*\}/)?.[1] ?? "";
    const selectors = hidden.split(",").map((selector) => selector.replace(/\/\*.*?\*\//g, "").trim());
    for (const selector of ["button.menu-button", ".site-menu", "button.sheet-handle", ".auth-notice-bar"]) expect(selectors).toContain(selector);
  });
});
