// Fixture-only stand-in for @/hooks/use-toast. Renders every toast into a visible,
// pointer-transparent list so tests can read the exact title/description the modal emitted.
import { useSyncExternalStore } from "react";

type ToastInput = { title?: string; description?: string; variant?: string };
type Entry = ToastInput & { id: number };

let entries: Entry[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function toast(input: ToastInput) {
  const id = nextId++;
  entries = [...entries, { id, ...input }];
  emit();
  return { id };
}

export function useToast() {
  return { toast, toasts: entries };
}

export function FixtureToaster() {
  const list = useSyncExternalStore(
    listener => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    () => entries,
  );
  return (
    <ol
      data-testid="fixture-toasts"
      role="status"
      aria-label="Fixture toast output"
      style={{ position: "fixed", top: 0, left: 0, right: 0, zIndex: 200, margin: 0, padding: 4,
        listStyle: "none", pointerEvents: "none", font: "12px/1.4 sans-serif", color: "#000" }}
    >
      {list.map(item => (
        <li key={item.id} data-testid="fixture-toast" data-variant={item.variant ?? "default"}
          style={{ background: item.variant === "destructive" ? "#fde2e2" : "#e2fde8", padding: "4px 8px", marginBottom: 2 }}>
          <strong>{item.title}</strong>{item.description ? <span>: {item.description}</span> : null}
        </li>
      ))}
    </ol>
  );
}
