declare module 'jsdom' {
  export const JSDOM: new () => { window: { DOMParser: typeof DOMParser } };
}
