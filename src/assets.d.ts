declare module "*.css?raw" {
  const styles: string;
  export default styles;
}

declare module "*.html?raw" {
  const markup: string;
  export default markup;
}

declare const browser: typeof chrome | undefined;
