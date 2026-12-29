/// <reference types="vite/client" />
import type { RereApi } from '../../shared/api.ts';

declare global {
  interface Window {
    rere: RereApi;
  }
}
