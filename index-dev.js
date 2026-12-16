// Development entry point - uses TypeScript source directly (v3 API)

const { GridLayout } = require("./src/react/components/GridLayout");
const {
  ResponsiveGridLayout
} = require("./src/react/components/ResponsiveGridLayout");

module.exports = GridLayout;
module.exports.default = GridLayout;
module.exports.GridLayout = GridLayout;
module.exports.ReactGridLayout = GridLayout;
module.exports.Responsive = ResponsiveGridLayout;
module.exports.ResponsiveGridLayout = ResponsiveGridLayout;
module.exports.useContainerWidth =
  require("./src/react/hooks/useContainerWidth").useContainerWidth;
module.exports.GridTransferProvider =
  require("./src/react/context/GridTransferProvider").GridTransferProvider;
module.exports.pickTarget =
  require("./src/react/context/pickTarget").pickTarget;

Object.assign(module.exports, require("./src/core/constraints"));
Object.assign(module.exports, require("./src/core/compactors"));
Object.assign(module.exports, require("./src/core/position"));
