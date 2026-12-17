// Configuration for centralized backend API and WebSocket endpoints
export const BACKEND_URL = (() => {
  if (process.env.NEXT_PUBLIC_BACKEND_URL) {
    return process.env.NEXT_PUBLIC_BACKEND_URL.trim().replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined') {
    const host = window.location.hostname || 'localhost';
    return `http://${host}:8000`;
  }
  return 'http://localhost:8000';
})();

export const WS_URL = BACKEND_URL.startsWith('https://')
  ? BACKEND_URL.replace(/^https:\/\//, 'wss://')
  : BACKEND_URL.replace(/^http:\/\//, 'ws://');
