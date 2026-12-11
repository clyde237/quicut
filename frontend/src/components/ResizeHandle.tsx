import { useRef, useState } from "react";

type Axis = "x" | "y";

interface ResizeHandleProps {
  /** "x" sépare deux panneaux côte à côte, "y" sépare deux zones empilées. */
  axis: Axis;
  /** Appliqué à chaque mouvement du pointeur, en pixels (delta relatif au dernier événement). */
  onDelta: (delta: number) => void;
  /** Double-clic ou touche "Home" : restaure la taille par défaut. */
  onReset?: () => void;
  title?: string;
  className?: string;
}

/**
 * Poignée de redimensionnement à glisser entre deux zones du studio.
 * Elle est aussi utilisable au clavier (flèches, avec Shift pour un pas plus grand).
 */
export function ResizeHandle({ axis, onDelta, onReset, title, className }: ResizeHandleProps) {
  const [active, setActive] = useState(false);
  const onDeltaRef = useRef(onDelta);
  onDeltaRef.current = onDelta;

  const finishDragRef = useRef<(() => void) | null>(null);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();

    // Nettoie un éventuel drag précédent interrompu.
    finishDragRef.current?.();

    let last = axis === "x" ? e.clientX : e.clientY;

    const move = (ev: PointerEvent) => {
      const pos = axis === "x" ? ev.clientX : ev.clientY;
      const delta = pos - last;
      if (delta === 0) return;
      last = pos;
      onDeltaRef.current(delta);
      ev.preventDefault();
    };

    const finish = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      setActive(false);
      finishDragRef.current = null;
    };

    finishDragRef.current = finish;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    document.body.style.userSelect = "none";
    document.body.style.cursor = axis === "x" ? "col-resize" : "row-resize";
    setActive(true);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 40 : 8;
    const previous = axis === "x" ? "ArrowLeft" : "ArrowUp";
    const next = axis === "x" ? "ArrowRight" : "ArrowDown";

    if (e.key === previous) {
      e.preventDefault();
      onDelta(-step);
    } else if (e.key === next) {
      e.preventDefault();
      onDelta(step);
    } else if (e.key === "Home") {
      e.preventDefault();
      onReset?.();
    }
  };

  const isX = axis === "x";

  return (
    <div
      role="separator"
      aria-orientation={isX ? "vertical" : "horizontal"}
      aria-label={title}
      tabIndex={0}
      title={title}
      onPointerDown={handlePointerDown}
      onDoubleClick={() => onReset?.()}
      onKeyDown={handleKeyDown}
      className={`group relative shrink-0 z-30 flex items-center justify-center bg-[#0b0b10] outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 ${
        isX ? "w-2 h-full cursor-col-resize" : "h-2 w-full cursor-row-resize"
      } ${active ? "bg-cyan-500/25" : "hover:bg-cyan-500/15"} transition-colors ${className ?? ""}`}
      style={{ touchAction: "none" }}
    >
      <span
        aria-hidden
        className={`rounded-full transition-colors ${
          isX ? "w-0.5 h-10" : "h-0.5 w-10"
        } ${
          active
            ? "bg-cyan-300"
            : "bg-zinc-600 group-hover:bg-cyan-400 group-focus-visible:bg-cyan-400"
        }`}
      />
    </div>
  );
}
