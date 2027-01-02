import React from "react";
import { act, render, fireEvent } from "@testing-library/react";
import GridLayout from "../../src/react/components/GridLayout";
import { useEvent } from "../../src/react/utils";

const suspense = new Promise<void>(() => {});

describe("committed event callbacks", () => {
  it("does not use a callback from a suspended transition", async () => {
    const seen: string[] = [];
    let setLabel!: React.Dispatch<React.SetStateAction<string>>;
    function Probe({ label }: { label: string }) {
      const handle = useEvent(() => seen.push(label));
      if (label === "pending") throw suspense;
      return <button onClick={handle}>{label}</button>;
    }
    function Scene() {
      const [label, set] = React.useState("initial");
      setLabel = set;
      return (
        <React.Suspense fallback={<span>fallback</span>}>
          <Probe label={label} />
        </React.Suspense>
      );
    }
    const view = render(<Scene />);
    await act(async () => {
      React.startTransition(() => setLabel("pending"));
    });
    const button = view.getByRole("button", { name: "initial" });
    fireEvent.click(button);
    await act(async () => setLabel("final"));
    fireEvent.click(view.getByRole("button", { name: "final" }));
    expect(seen).toEqual(["initial", "final"]);
  });

  it.each(["drag", "resize"])(
    "uses only the committed %s-start callback",
    async kind => {
      const seen: string[] = [];
      const rendered: string[] = [];
      const props = {
        width: 1200,
        layout: [{ i: "a", x: 0, y: 0, w: 2, h: 2 }],
        dragConfig: { threshold: 0 },
        children: <div key="a">a</div>
      };
      let setLabel!: React.Dispatch<React.SetStateAction<string>>;
      function Gate({ label }: { label: string }) {
        rendered.push(label);
        if (label === "pending") throw suspense;
        return <span data-testid="committed">{label}</span>;
      }
      function Scene() {
        const [label, set] = React.useState("initial");
        setLabel = set;
        return (
          <React.Suspense fallback={<span>fallback</span>}>
            <GridLayout
              {...props}
              onDragStart={() => seen.push("drag:" + label)}
              onResizeStart={() => seen.push("resize:" + label)}
            />
            <Gate label={label} />
          </React.Suspense>
        );
      }
      const view = render(<Scene />);
      const gesture = () => {
        const target = view.container.querySelector(
          kind === "resize" ? ".react-resizable-handle-se" : ".react-grid-item"
        )!;
        fireEvent.mouseDown(target, {
          button: 0,
          buttons: 1,
          clientX: 10,
          clientY: 10
        });
        fireEvent.mouseMove(document, {
          button: 0,
          buttons: 1,
          clientX: 20,
          clientY: 20
        });
        fireEvent.mouseUp(document, {
          button: 0,
          buttons: 0,
          clientX: 20,
          clientY: 20
        });
      };

      await act(async () => {
        React.startTransition(() => setLabel("pending"));
      });
      expect(rendered).toContain("pending");
      expect(view.getByTestId("committed").textContent).toBe("initial");
      gesture();
      await act(async () => setLabel("final"));
      expect(view.getByTestId("committed").textContent).toBe("final");
      gesture();
      expect(seen).toEqual([kind + ":initial", kind + ":final"]);
    }
  );
});
