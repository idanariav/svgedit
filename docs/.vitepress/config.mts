/**
 * config.mts — VitePress config of the user guide site: the pages of `docs/user-tutorials`, published to GitHub
 * Pages at `/svgedit/` (`.github/workflows/docs.yml`). The sidebar is read from that folder's `README.md`, the
 * guide's own index, so a new page is listed in one place. The editor links here through `docsBaseUrl`.
 */
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vitepress'

type SidebarGroup = { text: string, items: Array<{ text: string, link: string }> }

/** `## Group` headings and their `- [Title](page.md)` lines, as sidebar groups. */
const sidebarFromIndex = (markdown: string): SidebarGroup[] => {
  const groups: SidebarGroup[] = []
  for (const line of markdown.split('\n')) {
    const heading = /^##\s+(.+)$/.exec(line)
    if (heading) groups.push({ text: heading[1].trim(), items: [] })
    const link = /^-\s+\[([^\]]+)\]\(([^)]+)\.md\)/.exec(line)
    if (link && groups.length) groups[groups.length - 1].items.push({ text: link[1], link: `/${link[2]}` })
  }
  return groups
}

export default defineConfig({
  title: 'SVG-Edit Guide',
  description: 'How every tool and feature of the editor works',
  srcDir: 'user-tutorials',
  base: '/svgedit/',
  cleanUrls: true,
  rewrites: { 'README.md': 'index.md' },
  lastUpdated: true,
  themeConfig: {
    search: { provider: 'local' },
    sidebar: sidebarFromIndex(readFileSync(new URL('../user-tutorials/README.md', import.meta.url), 'utf8')),
    outline: { level: [2, 2] },
    socialLinks: [{ icon: 'github', link: 'https://github.com/idanariav/svgedit' }]
  }
})
