// Export the running site to plain static files in static-site/.
//
//   PLAYWRIGHT_MODULE=<path to playwright/index.mjs> \
//     node scripts/export-static.mjs <site-url> <out-dir> <media-dir> <calendly-link>
//
// <site-url> is a production run of this app (`pnpm build && pnpm start`) with the content loaded.
// <media-dir> holds the media files flat, by file name. The export keeps the rendered HTML and CSS,
// drops the Next.js scripts, renames the CSS module classes to readable names, points fonts,
// photos and links at relative paths, and swaps the booking form for a plain form that opens
// Calendly. Interactive parts run from static-site/js/site.js, which is kept by hand.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const [base, outDir, mediaDir, calendly] = process.argv.slice(2)
if (!base || !outDir || !mediaDir || !calendly || !process.env.PLAYWRIGHT_MODULE) {
  console.error('usage: PLAYWRIGHT_MODULE=<path to playwright/index.mjs> node scripts/export-static.mjs <site-url> <out-dir> <media-dir> <calendly-link>')
  process.exit(2)
}
const root = path.resolve(import.meta.dirname, '..')
// The out dir gets emptied, so it must be a folder of its own inside this repo, such as static-site.
const out = path.resolve(outDir)
if (path.dirname(out) !== root || ['.git', 'src', 'scripts', 'node_modules', 'media'].includes(path.basename(out))) {
  console.error(`export-static: the out dir must be a new folder at the repo root, such as static-site; got ${outDir}`)
  process.exit(2)
}


const fetchText = async (url) => {
  const response = await fetch(url)
  if (!response.ok && response.status !== 404) throw new Error(`${response.status} ${url}`)
  return response.text()
}

// ---- Readable class names --------------------------------------------------------------------
// CSS modules compile `.header` in SiteHeader.module.css to `.JMfsBq_header`. Match each compiled
// prefix to the module whose names it uses, and rename it to `site-header-header`.
const kebab = (name) => name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
const moduleFiles = []
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full)
    else if (entry.name.endsWith('.module.css')) moduleFiles.push(full)
  }
}
walk(path.join(root, 'src'))
const modules = moduleFiles.map((file) => {
  const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const names = new Set([...css.matchAll(/\.([A-Za-z][A-Za-z0-9]*)/g)].map((m) => m[1]))
  // A compiled name stops at the first hyphen, so `run-in` reads as `run`.
  for (const m of css.matchAll(/@keyframes\s+([A-Za-z][\w-]*)/g)) names.add(m[1].split('-')[0])
  return { file, names, base: kebab(path.basename(file, '.module.css')) }
})
const baseCount = new Map()
for (const { base: name } of modules) baseCount.set(name, (baseCount.get(name) ?? 0) + 1)
// Two modules share a name (home and pages both have Bench.module.css): name them by their folders
// under src/components, such as home-bench and pages-bench.
for (const mod of modules) {
  if (baseCount.get(mod.base) === 1) {
    mod.label = mod.base
    continue
  }
  const folders = path.relative(path.join(root, 'src/components'), path.dirname(mod.file)).split(path.sep).map(kebab)
  if (folders.at(-1) === mod.base) folders.pop()
  mod.label = [...folders, mod.base].join('-')
}

// Compiled prefixes are six characters from [A-Za-z0-9_-], with a leading underscore when they
// would start with a digit.
const TOKEN = /(?<![\w-])(_?[A-Za-z0-9_-]{6})_([A-Za-z][A-Za-z0-9]*)/g
const prefixMap = new Map()
// homeTexts: the home page's HTML. Two modules can have the same names (the home and piece
// booking bars); the one under components/home is the one the home page uses.
const buildPrefixMap = (texts, homeText) => {
  const seen = new Map()
  for (const text of texts) {
    for (const [, prefix, name] of text.matchAll(TOKEN)) {
      if (!seen.has(prefix)) seen.set(prefix, new Set())
      seen.get(prefix).add(name)
    }
  }
  for (const [prefix, names] of seen) {
    if (names.has('variable') && names.size === 1) continue
    const fits = modules.filter((mod) => [...names].every((name) => mod.names.has(name)))
    if (fits.length === 0) continue
    fits.sort((a, b) => a.names.size - b.names.size)
    const best = fits.filter((mod) => mod.names.size === fits[0].names.size)
    const onHome = homeText.includes(`${prefix}_`)
    const pick = best.find((mod) => mod.label.startsWith('home-') === onHome) ?? best[0]
    prefixMap.set(prefix, pick.label)
  }
}
// next/font gives each font a class that sets its variable (--font-display or --font-sans).
const fontClasses = new Map()
const rename = (text) =>
  text.replace(TOKEN, (match, prefix, name) => {
    if (prefixMap.has(prefix)) return `${prefixMap.get(prefix)}-${name}`
    if (fontClasses.has(prefix)) return `${fontClasses.get(prefix)}-${name.toLowerCase()}`
    return match
  })

// ---- Pages -------------------------------------------------------------------------------------
const pages = [
  { route: '/', out: 'index.html' },
  { route: '/catalog', out: 'catalog/index.html' },
  { route: '/studio', out: 'studio/index.html' },
  { route: '/contact', out: 'contact/index.html' },
  { route: '/book', out: 'book/index.html' },
  { route: '/faq', out: 'faq/index.html' },
  { route: '/privacy', out: 'privacy/index.html' },
]
const catalogHtml = await fetchText(`${base}/catalog`)
for (const [, slug] of catalogHtml.matchAll(/href="\/catalog\/([a-z0-9-]+)"/g)) {
  if (!pages.some((page) => page.route === `/catalog/${slug}`)) {
    pages.push({ route: `/catalog/${slug}`, out: `catalog/${slug}/index.html` })
  }
}

const raw = new Map()
for (const page of pages) raw.set(page.route, await fetchText(base + page.route))

// The 404 page draws in the browser, so read its rendered HTML from a page the server does draw
// (Contact), and put the not-found content in its main.
const notFoundHtml = await renderNotFound()

// ---- CSS ---------------------------------------------------------------------------------------
const cssHrefs = []
for (const html of [...raw.values(), notFoundHtml]) {
  for (const [, href] of html.matchAll(/<link rel="(?:stylesheet|preload)" href="(\/_next\/static\/chunks\/[^"]+\.css)"/g)) {
    if (!cssHrefs.includes(href)) cssHrefs.push(href)
  }
}
const cssParts = []
for (const href of cssHrefs) cssParts.push(await fetchText(base + href))
// Tokens only set custom properties, so they can go first.
cssParts.sort((a, b) => Number(!a.startsWith(':root')) - Number(!b.startsWith(':root')))

const fontFiles = new Map()
let css = cssParts.join('\n')
css = css.replace(/url\(\.\.\/media\/([^)]+)\)/g, (_, file) => {
  const clean = file.replace(/-s\.p\.[^.]+\.ttf$/, '.ttf').replace(/_Italic/, '-Italic')
  fontFiles.set(file, clean)
  return `url(../fonts/${clean})`
})
buildPrefixMap([css, ...raw.values(), notFoundHtml], raw.get('/'))
for (const [, prefix, name] of css.matchAll(/\.(_?[A-Za-z0-9_-]{6})_variable\{--font-([a-z]+)/g)) fontClasses.set(prefix, `font-${name}`)
css = rename(css)

// Every page and the CSS are fetched by now, so a server error leaves the old folder in place.
cleanOut()
mkdirSync(path.join(outDir, 'css'), { recursive: true })
writeFileSync(path.join(outDir, 'css/site.css'), `${css.replace(/\}(?=[^\n])/g, '}\n')}\n`)

mkdirSync(path.join(outDir, 'fonts'), { recursive: true })
for (const [file, clean] of fontFiles) {
  const response = await fetch(`${base}/_next/static/media/${file}`)
  writeFileSync(path.join(outDir, 'fonts', clean), Buffer.from(await response.arrayBuffer()))
}

// ---- HTML --------------------------------------------------------------------------------------
const images = new Set()

// prefix: what goes before a site path. '../' style for normal pages, '/' for 404.html, which
// hosts serve at any depth.
function rewrite(html, { prefix, route }) {
  let out = html
  // Scripts: Next's data scripts sit at the end of the body; drop them all. Then keep JSON-LD and
  // the home loader's inline script, and drop the rest.
  out = out.replace(/<script id="_R_">[\s\S]*<\/body>/, '</body>')
  out = out.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, (tag) => {
    if (tag.includes('application/ld+json')) return tag.replace(/,"url":"[^"]*"/, '')
    if (tag.includes("getElementById('home-loader')") && !tag.includes('__next_f')) return tag
    return ''
  })
  out = out.replace(/<link rel="preload" as="script"[^>]*\/>/g, '')
  out = out.replace(/<link rel="preload" href="\/_next\/static\/chunks\/[^"]+\.css" as="style"\/>/g, '')
  out = out.replace(/<link rel="stylesheet" href="\/_next\/static\/chunks\/[^"]+\.css"[^>]*\/>/g, '')
  out = out.replace(/<link rel="preload" href="\/_next\/static\/media\/([^"]+)"/g, (_, file) =>
    `<link rel="preload" href="${prefix}fonts/${fontFiles.get(file) ?? file}"`)
  out = out.replace('</head>', `<link rel="stylesheet" href="${prefix}css/site.css"/><link rel="icon" href="data:,"/></head>`)
  out = out.replace(/<meta name="robots" content="noindex"\/>/g, '')
  out = out.replace(/<meta name="next-size-adjust" content=""\/>/g, '')
  out = out.replace(/<!--\/?\$-->|<!-- -->/g, '')
  out = out.replace(/<div hidden=""><\/div>/g, '')
  out = out.replace(/ data-nimg="1"/g, '')
  // Photos.
  out = out.replace(/\/api\/media\/file\/([^"\s,]+)/g, (_, file) => {
    const name = decodeURIComponent(file)
    // Only bare file names, so page text can't point the copy outside the media folder.
    if (name !== path.basename(name) || name.startsWith('.')) throw new Error(`refusing photo path ${name}`)
    images.add(name)
    return `${prefix}images/${file}`
  })
  // Links between pages.
  out = out.replace(/href="\/([a-z0-9/-]*)(\?[^"#]*)?(#[^"]*)?"/g, (_, sitePath, _query, hash = '') => {
    const target = sitePath ? `${prefix}${sitePath.replace(/\/?$/, '/')}` : prefix || './'
    return `href="${target}${hash}"`
  })
  out = rename(out)
  out = out.replace('</body>', `<script src="${prefix}js/site.js" defer></script></body>`)
  out = staticForm(out)
  void route
  return out
}

// The booking form can't save without a server. Keep its look, drop the photo field, and send the
// name and email to Calendly, which fills them in from the link.
function staticForm(html) {
  return html
    .replace(/<form class="([^"]+)" noValidate="" method="post">/g, `<form class="$1" method="get" action="${calendly}">`)
    .replace(/<p class="([^"]+)">Send your name and email, then pick a time on Calendly\.<\/p>/g,
      '<p class="$1">Add your name and email, then pick a time on Calendly.</p>')
    .replace(/<div class="[^"]+"><label class="[^"]+" for="book-photo">[\s\S]*?<\/span><\/span><\/div>/g, '')
    .replace(/ value=""\/>/g, ' required=""/>')
    .replace(/<b>You send this form<\/b>Your name and email, and a photo if you have one\./g,
      '<b>You send this form</b>Your name and email. Bring any photos to the call.')
    .replace(/Your request will name this piece\. Pick a time on Calendly\./g,
      'Tell us its name when we meet. Pick a time on Calendly.')
}

async function renderNotFound() {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE)
  const browser = await chromium.launch()
  const page = await browser.newPage()
  await page.goto(`${base}/no-such-page`, { waitUntil: 'networkidle' })
  const main = await page.evaluate(() => document.querySelector('main').innerHTML)
  const head = await page.evaluate(() =>
    [...document.querySelectorAll('link[rel="stylesheet"]')].map((link) => link.getAttribute('href')))
  await browser.close()
  const contact = await fetchText(`${base}/contact`)
  return contact
    .replace(/<title>[^<]*<\/title>/, '<title>Page not found · Diamond &amp; Co.</title>')
    .replace(/aria-current="page" /g, '')
    .replace(/<main id="main">[\s\S]*<\/main>/, `<main id="main">${main}</main>`)
    .replace('</head>', `${head.map((href) => `<link rel="stylesheet" href="${href}"/>`).join('')}</head>`)
}

// Put block elements on their own indented lines, so the words are easy to find and edit.
// Whitespace between block boxes draws nothing, so the pages look the same.
const BLOCKS = new Set(('html head body header footer main nav section article aside div ul ol li dl dt dd p ' +
  'h1 h2 h3 h4 h5 h6 figure figcaption form fieldset legend details summary blockquote title meta link').split(' '))
const VOID = new Set(['meta', 'link', 'br', 'img', 'input', 'source', 'hr'])
function format(html) {
  const parts = html.split(/(<script\b[\s\S]*?<\/script>|<svg\b[\s\S]*?<\/svg>|<!DOCTYPE[^>]*>|<\/?[a-zA-Z][^>]*>)/)
  let out = ''
  let depth = 0
  const stack = []
  const line = () => `\n${'  '.repeat(depth)}`
  for (const part of parts) {
    if (!part) continue
    const open = part.match(/^<([a-zA-Z][a-zA-Z0-9]*)/)
    const close = part.match(/^<\/([a-zA-Z][a-zA-Z0-9]*)/)
    if (part.startsWith('<!DOCTYPE')) {
      out += part
    } else if (part.startsWith('<script')) {
      out += line() + part
    } else if (open && BLOCKS.has(open[1].toLowerCase())) {
      const tag = open[1].toLowerCase()
      out += line() + part
      if (stack.length) stack[stack.length - 1].hasBlock = true
      if (!VOID.has(tag) && !part.endsWith('/>')) {
        stack.push({ tag, hasBlock: false })
        depth++
      }
    } else if (close && BLOCKS.has(close[1].toLowerCase())) {
      const frame = stack.pop()
      depth = Math.max(0, depth - 1)
      out += (frame?.hasBlock ? line() : '') + part
    } else {
      out += part
    }
  }
  return out.trimStart()
}

const write = (file, html) => {
  mkdirSync(path.dirname(path.join(outDir, file)), { recursive: true })
  writeFileSync(path.join(outDir, file), `${format(html)}\n`)
}

for (const page of pages) {
  const depth = page.out.split('/').length - 1
  const prefix = '../'.repeat(depth)
  write(page.out, rewrite(raw.get(page.route), { prefix, route: page.route }))
}
const notFound = rewrite(notFoundHtml, { prefix: '/', route: '/404' })
write('404.html', notFound)

// Thank-you page: the not-found layout with its own words, for Calendly's "redirect after
// booking" setting.
const thanks = rewrite(notFoundHtml, { prefix: '../', route: '/thank-you' })
  .replace(/<title>[^<]*<\/title>/, '<title>Thank you · Diamond &amp; Co.</title>')
  .replace('>Page not found</p>', '>Thank you</p>')
  .replace(/>This page <em>isn(?:'|&#x27;|&apos;)t here\.<\/em>/, '>See you <em>soon.</em>')
  .replace(/The link may be old, or a piece may have moved\. These will get you back:/,
    'Your consultation is booked. Calendly has emailed you the time and the link to join. While you wait:')
  .replace(/<li><a href="\.\.\/book\/">Book a free consultation<\/a><\/li>/, '')
  .replace(/(aria-hidden="true">)404(<\/div>)/, '$1&amp;$2')
write('thank-you/index.html', thanks)

mkdirSync(path.join(outDir, 'js'), { recursive: true })
copyFileSync(path.join(root, 'scripts/static-site.js'), path.join(outDir, 'js/site.js'))
// Apache hosts (GoDaddy's cPanel) need this to show 404.html; Netlify and Cloudflare find it alone.
writeFileSync(path.join(outDir, '.htaccess'), 'ErrorDocument 404 /404.html\n')

mkdirSync(path.join(outDir, 'images'), { recursive: true })
for (const file of images) {
  const from = path.join(mediaDir, file)
  if (!existsSync(from)) throw new Error(`missing photo ${file}`)
  copyFileSync(from, path.join(outDir, 'images', file))
}

console.log(JSON.stringify({ pages: pages.length + 2, images: images.size, fonts: [...fontFiles.values()], classes: Object.fromEntries(prefixMap) }, null, 1))

// Start clean, but keep the hand-written README and the font licences.
function cleanOut() {
  if (!existsSync(outDir)) return
  for (const entry of readdirSync(outDir)) {
    if (entry === 'README.md') continue
    if (entry === 'fonts') {
      for (const font of readdirSync(path.join(outDir, entry))) {
        if (font.endsWith('.ttf')) rmSync(path.join(outDir, entry, font))
      }
      continue
    }
    rmSync(path.join(outDir, entry), { recursive: true })
  }
}
