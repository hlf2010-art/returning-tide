// Keep the portrait renderer and profile data out of the boot path. A slow
// download must not reopen a panel the player already dismissed.
export function lazyProfile(options, onError, load = () => import('./profile.js')) {
  let panel = null, loading = null, wanted = false, tab = null;
  const api = {
    get isOpen() { return panel ? panel.isOpen : wanted; },
    open(next = null) {
      if (panel) return panel.open(next);
      wanted = true;
      tab = next;
      if (!loading) {
        loading = load().then(({ createProfile }) => {
          panel = createProfile(options);
          if (wanted) panel.open(tab);
        }).catch((err) => {
          loading = null;
          if (!wanted) return;
          wanted = false;
          options.onClose();
          onError(err);
        });
      }
      return loading;
    },
    close() {
      if (panel) return panel.close();
      if (wanted) { wanted = false; options.onClose(); }
    },
    key(code) {
      if (panel) panel.key(code);
      else if (code === 'Escape' || code === 'KeyI') api.close();
    },
  };
  return api;
}
