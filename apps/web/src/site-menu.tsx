import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { Icon } from "./icon.tsx";

/**
 * スマホ幅のヘッダーの右端のハンバーガーと、開いたときの中身。中身にカポの `select` と「選び方」の `details` が入るので、
 * `role="menu"`（矢印キーの操作が要る）は使わず、ふつうの領域にする。外を押す・Esc で閉じる。
 * 開閉の状態と、閉じたあとのフォーカスは親が持つ（`onClose(true)` はフォーカスを戻したいとき）。
 */
export function SiteMenu(props: {
  open: boolean;
  buttonRef: RefObject<HTMLButtonElement | null>;
  onToggle: () => void;
  onClose: (restoreFocus: boolean) => void;
  children: ReactNode;
}) {
  const { open, buttonRef } = props;
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose; // 親が描き直すたびにリスナーを付け直さない（Esc を受ける順序も変わらない）
  const body = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose.current(true);
    };
    const onPress = (event: Event) => {
      const target = event.target as Node;
      // 押した先が、ボタンと中身の外のときだけ。押した先へフォーカスが移るので、戻さない
      if (!buttonRef.current?.contains(target) && !body.current?.contains(target)) onClose.current(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPress);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPress);
    };
  }, [open, buttonRef]);

  return (
    <>
      <button type="button" className="menu-button" ref={buttonRef} aria-label="メニュー" aria-expanded={open} onClick={props.onToggle}>
        <Icon name="menu" />
      </button>
      {open && (
        <section className="site-menu" aria-label="メニューの項目" ref={body}>
          {props.children}
        </section>
      )}
    </>
  );
}
