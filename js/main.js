(() => {
  'use strict';

  const { PaintKernel, plugins } = window.MonocGraphia;
  const initSize = PaintKernel.getRecommendedSize();
  const app = new PaintKernel(initSize.w, initSize.h);

  app.use(plugins.StabilizerPlugin);
  app.use(plugins.SelectPlugin);
  app.use(plugins.DrawToolsPlugin);
  app.use(plugins.VectorShapePlugin);
  app.use(plugins.UtilityToolsPlugin);
  app.use(plugins.TopControlsPlugin);
  app.use(plugins.FileStoragePlugin);
  app.use(plugins.RightPanelPlugin);
  app.use(plugins.HomeScreenPlugin);

  app.selectTool('pen');
  window.monocApp = app;
})();
