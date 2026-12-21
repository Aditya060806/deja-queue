import { SiteData } from '../data.js';
import { page, esc } from '../html.js';

export function renderNotFound(data: SiteData, base: string): string {
  const body = `<div class="page-head">
    <h1>Page not found</h1>
    <p class="lede">This address has no page. The evidence may have moved when the site was rebuilt.</p>
    <div class="page-actions">
      <a class="btn btn-primary" href="${esc(base)}dashboard/">Explore dashboard</a>
      <a class="btn btn-ghost" href="${esc(base)}runs/">Every run</a>
    </div>
  </div>`;
  return page({ title: 'Page not found', description: 'This address has no page.', depth: 0, section: 'none', base, body, data });
}
