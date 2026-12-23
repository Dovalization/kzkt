/** A file imported as its text, which Vite does for `?raw`. */
declare module "*.yaml?raw" {
  const text: string;
  export default text;
}
