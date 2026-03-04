// UrlState: read/write app state from/to URL query parameters.
// Syncs: sort, filter, image (viewer deep-link).

export const UrlState = {
    read() {
        const params = new URLSearchParams(window.location.search);
        return {
            sort: params.get('sort') || 'name',
            filter: params.get('filter') || '',
            imageId: params.get('image') || null,
        };
    },

    write(state) {
        const params = new URLSearchParams();
        if (state.sort && state.sort !== 'name') params.set('sort', state.sort);
        if (state.filter) params.set('filter', state.filter);
        if (state.imageId) params.set('image', state.imageId);

        const qs = params.toString();
        const url = qs ? `?${qs}` : window.location.pathname;
        history.pushState(null, '', url);
    },
};
