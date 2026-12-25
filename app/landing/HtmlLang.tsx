/** Sets the document language on pages whose language differs from the shared root layout's "en". It runs while the page is
 *  parsed, before first paint, so screen readers and browser translation see the right language. The page content also carries
 *  its own lang attribute, which is what search engines read from the server-rendered HTML. */
export function HtmlLang({ lang }: { lang: string }) {
  return <script dangerouslySetInnerHTML={{ __html: `document.documentElement.lang=${JSON.stringify(lang)}` }} />;
}
