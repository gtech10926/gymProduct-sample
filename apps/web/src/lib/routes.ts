// Query-string routes so the app can be exported as static files (GitHub Pages has no server).
export const memberHref = (id: string) => `/members/view?id=${encodeURIComponent(id)}`;
export const receiptHref = (id: string) => `/receipt?id=${encodeURIComponent(id)}`;
