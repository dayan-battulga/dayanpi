import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useDragOrder } from "@/hooks/useDragOrder";

// Motion's Reorder drives these in the page: grab on the dots' press, lift when the drag starts, onReorder at each swap,
// drop a frame after the release. A real drag needs a browser's layout, which jsdom doesn't have.
const IDS = ["h1", "h2", "h3", "m1", "m2"];
const byPriority = (id: string) => IDS.filter((other) => other[0] === id[0]);

it("holds the dragged order while it's dragged, inside the row's own group, and moves it once when it's let go", () => {
  const onMove = vi.fn();
  const { result } = renderHook(() => useDragOrder(IDS, onMove, byPriority));
  act(() => result.current.grab("h1"));
  expect(result.current.values).toEqual(["h1", "h2", "h3"]); // it can only trade places with its own priority's rows
  act(() => result.current.lift());
  expect(result.current.lifted).toBe("h1");
  act(() => result.current.onReorder(["h2", "h1", "h3"]));
  act(() => result.current.onReorder(["h2", "h3", "h1"]));
  expect(result.current.ids).toEqual(["h2", "h3", "h1", "m1", "m2"]);
  expect(onMove).not.toHaveBeenCalled();
  act(() => result.current.drop());
  expect(onMove).toHaveBeenCalledExactlyOnceWith(["h2", "h3", "h1"], "h1");
  expect(result.current.lifted).toBeNull();
  expect(result.current.values).toEqual(IDS);
});

it("moves nothing for a press that never became a drag, or a drag that ended where it started", () => {
  const onMove = vi.fn();
  const { result } = renderHook(() => useDragOrder(IDS, onMove, byPriority));
  act(() => result.current.grab("m1"));
  act(() => result.current.release());
  expect(result.current.values).toEqual(IDS);
  act(() => result.current.grab("m1"));
  act(() => result.current.lift());
  act(() => result.current.onReorder(["m2", "m1"]));
  act(() => result.current.onReorder(["m1", "m2"]));
  act(() => result.current.release()); // the release reaches the dots before Motion's drag end: it waits for that
  expect(result.current.lifted).toBe("m1");
  act(() => result.current.drop());
  expect(onMove).not.toHaveBeenCalled();
});

it("moves a row a place with the arrow keys, never past its group", () => {
  const onMove = vi.fn();
  const { result } = renderHook(() => useDragOrder(IDS, onMove, byPriority));
  act(() => result.current.step("h3", 1));
  expect(onMove).not.toHaveBeenCalled();
  act(() => result.current.step("h3", -1));
  expect(onMove).toHaveBeenCalledExactlyOnceWith(["h1", "h3", "h2"], "h3");
});

it("lets every row pass every other without a group", () => {
  const onMove = vi.fn();
  const { result } = renderHook(() => useDragOrder(IDS, onMove));
  act(() => result.current.grab("m2"));
  expect(result.current.values).toEqual(IDS);
  act(() => result.current.lift());
  act(() => result.current.onReorder(["m2", "h1", "h2", "h3", "m1"]));
  act(() => result.current.drop());
  expect(onMove).toHaveBeenCalledExactlyOnceWith(["m2", "h1", "h2", "h3", "m1"], "m2");
});
