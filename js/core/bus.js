/* Простая шина событий */
(function () {
  window.Sky = window.Sky || {};
  const map = new Map();

  Sky.Bus = {
    on(name, fn) {
      if (!map.has(name)) map.set(name, new Set());
      map.get(name).add(fn);
      return () => this.off(name, fn);
    },
    off(name, fn) {
      const s = map.get(name);
      if (s) s.delete(fn);
    },
    emit(name, payload) {
      const s = map.get(name);
      if (s) for (const fn of Array.from(s)) {
        try { fn(payload); } catch (e) { console.error('[bus]', name, e); }
      }
      const all = map.get('*');
      if (all) for (const fn of Array.from(all)) {
        try { fn(name, payload); } catch (e) { console.error('[bus]', name, e); }
      }
    }
  };
})();
