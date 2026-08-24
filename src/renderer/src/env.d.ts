/// <reference types="vite/client" />
import type { MnaiApi } from '@shared/api'

declare global {
  interface Window {
    mnai: MnaiApi
  }
}

export {}
