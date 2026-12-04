/**
 * Centralized API & WebSocket configuration for CAVA frontend.
 * Reads environment variables from import.meta.env with localhost fallbacks.
 */

export const API_BASE_URL: string = (
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000'
).replace(/\/+$/, '');

export const WS_BASE_URL: string = (
  import.meta.env.VITE_WS_BASE_URL || 'ws://localhost:8000'
).replace(/\/+$/, '');
