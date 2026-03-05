// UrlState: synchronizes application state with URL query parameters.
// Supports sort, order, and imageId for deep-linking.

const DEFAULTS = { sort: 'name', order: 'asc', imageId: null };

export const UrlState = {
  read() {
    const params = new URLSearchParams(window.location.search);
    return {
      sort: params.get('sort') || DEFAULTS.sort,
      order: params.get('order') || DEFAULTS.order,
      imageId: params.get('image') || DEFAULTS.imageId,
    };
  },

  write(state) {
    const params = new URLSearchParams();
    if (state.sort && state.sort !== DEFAULTS.sort) params.set('sort', state.sort);
    if (state.order && state.order !== DEFAULTS.order) params.set('order', state.order);
    if (state.imageId) params.set('image', state.imageId);
    const qs = params.toString();
    const url = qs ? `?${qs}` : window.location.pathname;
    history.pushState(state, '', url);
  },

  replace(state) {
    const params = new URLSearchParams();
    if (state.sort && state.sort !== DEFAULTS.sort) params.set('sort', state.sort);
    if (state.order && state.order !== DEFAULTS.order) params.set('order', state.order);
    if (state.imageId) params.set('image', state.imageId);
    const qs = params.toString();
    const url = qs ? `?${qs}` : window.location.pathname;
    history.replaceState(state, '', url);
  },
};
