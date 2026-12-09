# Diamond & Co. website

This folder is the whole website: plain HTML pages, one stylesheet, the fonts, the photos and one small script. It needs no server, database or account beyond a host.

## Put it online in 3 steps

1. Sign up for a free static host, such as [Netlify](https://app.netlify.com/drop) or [Cloudflare Pages](https://pages.cloudflare.com/). A GoDaddy hosting plan works too.
2. Drag this folder (`static-site`) onto Netlify Drop, or upload it as a new Cloudflare Pages project. On GoDaddy, open File Manager and upload everything inside this folder into `public_html`.
3. Point your domain at the host, following the host's "add a custom domain" steps.

To check it on your own computer first, open a terminal in this folder, run `python3 -m http.server 8000`, then visit http://localhost:8000.

## Before you go live: set your Calendly link

The booking form sends the visitor's name and email to Calendly, which opens your booking page with both filled in. It now points at a placeholder, `https://calendly.com/diamond-co-placeholder/consultation`. Replace it with your own Calendly event link in these two files:

- `index.html` (the form near the bottom of the home page)
- `book/index.html`

In Calendly you can also send people to `https://<your-domain>/thank-you/` after they book: open the event, then **Booking page options → Confirmation page → Redirect to an external site**. Calendly may need a paid plan for this.

## Edit the words

Each page is one `index.html` file in its own folder:

| Page | File |
| --- | --- |
| Home | `index.html` |
| Catalog | `catalog/index.html` |
| A piece | `catalog/<piece-name>/index.html` |
| Studio | `studio/index.html` |
| Book | `book/index.html` |
| Questions | `faq/index.html` |
| Contact | `contact/index.html` |
| Privacy | `privacy/index.html` |
| Thank you | `thank-you/index.html` |
| Page not found | `404.html` |

1. Open the file in a plain text editor, such as TextEdit (in plain text mode), Notepad or VS Code. Don't use Word.
2. Find the words with your editor's search (Ctrl+F or Cmd+F).
3. Change only the words between the tags. For example, in `<p class="page-head-lede">Consultations are free…</p>`, change the text and leave `<p …>` and `</p>` as they are.
4. Save, then upload the changed file to your host again (or drag the whole folder again on Netlify).

Text that shows on every page, such as the footer, opening hours and phone number, is in every file. Search and replace it in each one.

To swap a photo, put the new file in `images/` and change the file name in the page's `<img>` tag. Each photo is listed in `srcSet` in several sizes; give the new file name for each, or list one file only.

## What's in the folder

- `css/site.css`: all colours, fonts and layout. The colours are at the top, under `:root`.
- `fonts/`: Bodoni Moda and Jost, both under the SIL Open Font License, free to host.
- `images/`: the photos.
- `js/site.js`: the phone menu, the booking bar, the light on the home photo and photo zoom. The pages still read fine without it.
- `404.html` and `.htaccess`: the page-not-found page. Netlify and Cloudflare use `404.html` on their own; `.htaccess` sets it up on GoDaddy.
