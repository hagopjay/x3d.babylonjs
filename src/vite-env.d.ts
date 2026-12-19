/// <reference types="vite/client" />

declare module 'virtual:x3d-zoo' {
  const zoo: { index: { entries: import('./components/Dialogs').ZooEntry[] }; files: Record<string, string> };
  export default zoo;
}


declare module 'virtual:babylon-vendor' {
  const files: Record<string, string> | null;
  export default files;
}
