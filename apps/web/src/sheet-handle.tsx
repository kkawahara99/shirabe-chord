import { useRef, type PointerEvent, type RefObject } from "react";

/** この距離（px）未満の動きは、ドラッグでなくタップとみなす。 */
const TAP_LIMIT = 8;
/** 下へこの距離以上動いて離せば、速さによらず閉じる。 */
const CLOSE_DISTANCE = 64;
/** この距離以上動き、離す直前の速さが `FLICK_SPEED` 以上でも閉じる。 */
const FLICK_DISTANCE = 24;
/** 離す直前の速さを測る時間（ミリ秒）と、閉じる速さ（px/ms）。 */
const FLICK_WINDOW = 100;
const FLICK_SPEED = 0.5;

type Sample = { readonly y: number; readonly at: number };
type Gesture = { readonly pointerId: number; readonly startX: number; readonly startY: number; readonly samples: Sample[]; travel: number };

/**
 * スマホ幅の編集パネルの上端の帯。タップ・下へのドラッグ・キーボードで押すと、`onClose` を呼ぶ（Esc はパネル側）。
 * ポインターは、つまみから始まったものだけを見る。パネルの中のなぞりはスクロールのままで、閉じない。
 * `touch-action: none`（CSS）がないと、実機ではブラウザがなぞりを横取りして `pointercancel` になる。
 */
export function SheetHandle(props: { buttonRef: RefObject<HTMLButtonElement | null>; onClose: () => void }) {
  const gesture = useRef<Gesture | null>(null);
  /** ドラッグのあとに続く `click` では閉じない（閉じる距離に届かなかったときに、離した位置の `click` で閉じるのを防ぐ）。 */
  const ignoreClick = useRef(false);

  const down = (event: PointerEvent<HTMLButtonElement>) => {
    ignoreClick.current = false;
    gesture.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, samples: [{ y: event.clientY, at: performance.now() }], travel: 0 };
    // 指がつまみの外へ出ても、動きを受け取り続ける（jsdom には無い）
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const move = (event: PointerEvent<HTMLButtonElement>) => {
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;
    current.travel = Math.max(current.travel, Math.hypot(event.clientX - current.startX, event.clientY - current.startY));
    current.samples.push({ y: event.clientY, at: performance.now() });
  };
  const up = (event: PointerEvent<HTMLButtonElement>) => {
    const current = gesture.current;
    gesture.current = null;
    if (!current || current.pointerId !== event.pointerId) return;
    const at = performance.now();
    const travel = Math.max(current.travel, Math.hypot(event.clientX - current.startX, event.clientY - current.startY));
    if (travel < TAP_LIMIT) return; // タップ。閉じるのは、続く click
    ignoreClick.current = true;
    const distance = event.clientY - current.startY;
    // 離す直前の 100ms の中で、いちばん古い位置から測る。その間に動きが無ければ、最後の位置から
    const anchor = current.samples.find((sample) => sample.at >= at - FLICK_WINDOW) ?? current.samples[current.samples.length - 1]!;
    const speed = at > anchor.at ? (event.clientY - anchor.y) / (at - anchor.at) : 0;
    if (distance >= CLOSE_DISTANCE || (distance >= FLICK_DISTANCE && speed >= FLICK_SPEED)) props.onClose();
  };

  return (
    <button
      type="button"
      className="sheet-handle"
      ref={props.buttonRef}
      aria-label="編集を閉じる"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => {
        gesture.current = null; // 閉じずに、状態を捨てる
        ignoreClick.current = false;
      }}
      onKeyDown={() => {
        ignoreClick.current = false; // タッチで動かして閉じなかったあとは click が来ないので、キーボードの押下を無視しない
      }}
      onClick={() => {
        if (ignoreClick.current) ignoreClick.current = false;
        else props.onClose();
      }}
    >
      <span className="sheet-grip" aria-hidden="true" />
    </button>
  );
}
