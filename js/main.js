(() => {
  'use strict';

  const { PaintKernel, plugins } = window.MonocGraphia;
  const app = new PaintKernel(1280, 800);

  app.use(plugins.StabilizerPlugin);
  app.use(plugins.SelectPlugin);
  app.use(plugins.DrawToolsPlugin);
  app.use(plugins.VectorShapePlugin);
  app.use(plugins.UtilityToolsPlugin);
  app.use(plugins.TopControlsPlugin);
  app.use(plugins.FileStoragePlugin);
  app.use(plugins.RightPanelPlugin);

  app.selectTool('pen');
  window.monocApp = app; // デバッグ・外部拡張用
})();
