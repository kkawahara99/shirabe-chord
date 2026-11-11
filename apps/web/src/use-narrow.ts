import { useEffect, useState } from "react";

/** スマホ幅の判定。`screen` 付きなので、印刷では幅 1024px 以上の部品を使う（印刷の見た目は CSS でも守る）。 */
export const NARROW_QUERY = "screen and (max-width: 1023.98px)";

/** `matchMedia` が無い、または変化を受け取れない環境（jsdom）は `null`。幅 1024px 以上として扱う。 */
function narrowQuery(): MediaQueryList | null {
  if (typeof window.matchMedia !== "function") return null;
  const query = window.matchMedia(NARROW_QUERY);
  return typeof query.addEventListener === "function" ? query : null;
}

export const isNarrowNow = (): boolean => narrowQuery()?.matches ?? false;

/** 画面の幅が 1024px 未満か。部品の出し分けにだけ使い、開閉などの状態はこれに合わせて変えない。 */
export function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(isNarrowNow);
  useEffect(() => {
    const query = narrowQuery();
    if (!query) return;
    const update = () => setNarrow(query.matches);
    update(); // 描いてから効果が走るまでに変わっていた場合
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return narrow;
}
