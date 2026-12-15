declare module "react-resizable" {
  import * as React from "react";

  export interface ResizeCallbackData {
    node: HTMLElement;
    size: { width: number; height: number };
    handle: string;
  }

  export interface ResizableProps {
    children: React.ReactElement;
    width: number;
    height: number;
    className?: string;
    draggableOpts?: { disabled?: boolean; enableUserSelectHack?: boolean };
    minConstraints?: [number, number];
    maxConstraints?: [number, number];
    onResizeStart?: (e: React.SyntheticEvent, data: ResizeCallbackData) => void;
    onResize?: (e: React.SyntheticEvent, data: ResizeCallbackData) => void;
    onResizeStop?: (e: React.SyntheticEvent, data: ResizeCallbackData) => void;
    transformScale?: number;
    resizeHandles?: string[];
    handle?:
      | React.ReactElement
      | ((axis: string, ref: React.Ref<HTMLElement>) => React.ReactElement);
  }

  export class Resizable extends React.Component<ResizableProps> {}
}
