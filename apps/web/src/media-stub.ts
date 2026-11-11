import { act } from "@testing-library/react";
import { vi } from "vitest";

/** 画面が出し分けに使う幅の問い合わせ（`use-narrow.ts`）。 */
export const NARROW_QUERY = "screen and (max-width: 1023.98px)";
export const DARK_QUERY = "(prefers-color-scheme: dark)";

/**
 * テスト用の `matchMedia`。問い合わせごとに値とリスナーを持つので、幅の問い合わせが配色の問い合わせを上書きしない
 * （最後に登録したリスナーだけを残す作りだと、幅のリスナーが配色のリスナーを消す）。
 * 使い終わったら `vi.unstubAllGlobals()` で戻す。
 */
export function stubMedia(initial: { narrow: boolean; dark?: boolean }) {
  const state = { narrow: initial.narrow, dark: initial.dark ?? false };
  const listeners = new Map<string, Set<() => void>>();
  const queries: string[] = [];
  const matches = (query: string) => (query === NARROW_QUERY ? state.narrow : query === DARK_QUERY ? state.dark : false);
  vi.stubGlobal("matchMedia", (query: string) => {
    queries.push(query);
    const set = listeners.get(query) ?? new Set<() => void>();
    listeners.set(query, set);
    return {
      get matches() {
        return matches(query);
      },
      media: query,
      addEventListener: (_type: string, listener: () => void) => set.add(listener),
      removeEventListener: (_type: string, listener: () => void) => set.delete(listener),
    };
  });
  const fire = (query: string) => act(() => listeners.get(query)?.forEach((listener) => listener()));
  return {
    /** これまでに問い合わせた文字列。 */
    queries,
    setNarrow(narrow: boolean) {
      state.narrow = narrow;
      fire(NARROW_QUERY);
    },
    setDark(dark: boolean) {
      state.dark = dark;
      fire(DARK_QUERY);
    },
  };
}
