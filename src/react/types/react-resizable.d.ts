declare module "react-resizable" {
  import * as React from "react";

  export interface ResizeCallbackData {
    node: HTMLElement;
    size: { width: number; height: number };
    handle: string;
  }
  type Handler = (e: React.SyntheticEvent, data: ResizeCallbackData) => void;

  export class Resizable extends React.Component<{
    children: React.ReactElement;
    width: number;
    height: number;
    className?: string;
    draggableOpts?: { disabled?: boolean; enableUserSelectHack?: boolean };
    minConstraints?: [number, number];
    maxConstraints?: [number, number];
    onResizeStart?: Handler;
    onResize?: Handler;
    onResizeStop?: Handler;
    transformScale?: number;
    resizeHandles?: string[];
    handle?:
      | React.ReactElement
      | ((axis: string, ref: React.Ref<HTMLElement>) => React.ReactElement);
  }> {}
}
