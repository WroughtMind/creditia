/// <reference types="vite/client" />

declare module '*fonts/manifest.json' {
  const manifest: { family: string; weight: number; italic?: boolean; file: string }[];
  export default manifest;
}
