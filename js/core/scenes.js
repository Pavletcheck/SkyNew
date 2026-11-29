/* Реестр сцен (загружается до сцен) */
(function () {
  window.Sky = window.Sky || {};

  const Scenes = {
    map: {},
    current: null,
    currentName: null,

    register(name, scene) { this.map[name] = scene; },

    go(name, params) {
      const next = this.map[name];
      if (!next) {
        console.warn('[scenes] нет сцены', name);
        return;
      }
      if (this.current && this.current.exit) {
        try { this.current.exit(); } catch (e) { console.error(e); }
      }
      const root = document.getElementById('scene-ui');
      if (root) root.innerHTML = '';
      this.current = next;
      this.currentName = name;
      if (Sky.UI) {
        if (Sky.UI.closeSheet) Sky.UI.closeSheet();
        if (Sky.UI.closeShop) Sky.UI.closeShop();
      }
      if (next.enter) {
        try { next.enter(params || {}); } catch (e) { console.error('[scene enter]', e); }
      }
      Sky.Bus.emit('scene:changed', name);
    }
  };

  Sky.Scenes = Scenes;
})();
