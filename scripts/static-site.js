// Diamond & Co. site script. Every page loads it. It runs the phone menu, the booking bars, the
// light on the home photo and the photo zoom on piece pages. The pages read fine without it.
;(() => {
  const root = document.documentElement
  const reduce =
    matchMedia('(prefers-reduced-motion: reduce)').matches ||
    new URLSearchParams(location.search).get('motion') === 'reduce'
  const clamp = (value, min, max) => Math.min(Math.max(value, min), max)

  // ---- Phone menu ------------------------------------------------------------------------------
  const menuButton = document.querySelector('.site-header-menuButton')
  const menu = document.getElementById('menu')
  if (menuButton && menu) {
    if (reduce) menu.classList.add('phone-menu-instant')
    const isOpen = () => menuButton.getAttribute('aria-expanded') === 'true'
    const setOpen = (open) => {
      menuButton.setAttribute('aria-expanded', String(open))
      menuButton.textContent = open ? 'Close' : 'Menu'
      menu.classList.toggle('phone-menu-open', open)
      if (open) root.setAttribute('data-menu-open', '')
      else root.removeAttribute('data-menu-open')
    }
    menuButton.addEventListener('click', () => {
      setOpen(!isOpen())
      menuButton.focus()
    })
    menu.addEventListener('click', (event) => {
      if (event.target.closest('a')) setOpen(false)
    })
    document.querySelector('.site-header-mark')?.addEventListener('click', () => setOpen(false))
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !isOpen()) return
      setOpen(false)
      menuButton.focus()
    })
    matchMedia('(min-width: 760px)').addEventListener('change', (event) => event.matches && setOpen(false))
  }

  // ---- Booking bars ----------------------------------------------------------------------------
  // The bar shows once its page's main booking button has scrolled wholly above the screen, and
  // hides again near the end of the page and while the phone menu is open.
  const WHOLLY_ABOVE_VIEWPORT = { rootMargin: '100000px 0px -100% 0px', threshold: 1 }
  const ON_SCREEN_OR_ABOVE = { rootMargin: '100000px 0px 0px 0px' }

  function bookingBar({ bar, prefix, button, end, endOptions }) {
    if (!bar || !button || !end) return
    if (reduce) bar.classList.add(`${prefix}-instant`)
    const seen = { buttonAbove: false, endReached: false, menuOpen: false }
    const update = (next) => {
      Object.assign(seen, next)
      bar.classList.toggle(`${prefix}-shown`, seen.buttonAbove && !seen.endReached && !seen.menuOpen)
    }
    new IntersectionObserver((entries) => {
      for (const entry of entries) update({ buttonAbove: entry.intersectionRatio >= 1 })
    }, WHOLLY_ABOVE_VIEWPORT).observe(button)
    new IntersectionObserver((entries) => {
      for (const entry of entries) update({ endReached: entry.isIntersecting })
    }, endOptions).observe(end)
    new MutationObserver(() => update({ menuOpen: root.hasAttribute('data-menu-open') })).observe(root, {
      attributes: true,
      attributeFilter: ['data-menu-open'],
    })
  }

  bookingBar({
    bar: document.querySelector('.home-booking-bar-bar'),
    prefix: 'home-booking-bar',
    button: document.getElementById('hero-book'),
    end: document.getElementById('book'),
    endOptions: ON_SCREEN_OR_ABOVE,
  })
  bookingBar({
    bar: document.querySelector('.pages-piece-booking-bar-bar'),
    prefix: 'pages-piece-booking-bar',
    button: document.getElementById('piece-book'),
    end: document.querySelector('footer'),
    endOptions: undefined,
  })

  // ---- Piece cards: a slow zoom on hover, off for reduced motion --------------------------------
  if (reduce) {
    for (const card of document.querySelectorAll('.commissions-zoom')) card.classList.remove('commissions-zoom')
  }

  // ---- Home hero: the photo drifts as the page scrolls, and a light follows the pointer --------
  const hero = document.getElementById('hero')
  if (hero && !reduce) {
    let frame = 0
    const move = () => {
      frame = 0
      hero.style.setProperty('--py', `${clamp(window.scrollY * 0.3, 0, 96).toFixed(1)}px`)
    }
    move()
    addEventListener('scroll', () => (frame ||= requestAnimationFrame(move)), { passive: true })
  }

  const heroImage = document.getElementById('home-hero-image')
  const heroBox = heroImage?.closest('.hero-photo')
  const glow = heroBox?.querySelector('.hero-glow')
  if (heroImage && heroBox && glow) lightTheStone(heroBox, heroImage, glow)

  // The stone sits at the photo's focal point (the middle of the frame).
  function lightTheStone(box, img, glow) {
    const stone = { x: 0.5, y: 0.5 }
    const original = { width: img.width, height: img.height }
    let current = null
    let target = { x: 0, y: 0 }
    let lit = false
    let frame = 0

    const inCrop = (focus, scaled, shown) => focus * scaled - clamp(focus * scaled - shown / 2, 0, scaled - shown)

    const stoneOnScreen = () => {
      const shown = { width: img.naturalWidth || original.width, height: img.naturalHeight || original.height }
      const scale = Math.max(shown.width / original.width, shown.height / original.height)
      const inFile = {
        x: inCrop(stone.x, original.width * scale, shown.width),
        y: inCrop(stone.y, original.height * scale, shown.height),
      }
      const boxRect = box.getBoundingClientRect()
      const imgRect = img.getBoundingClientRect()
      const style = getComputedStyle(img)
      const fit = style.objectFit === 'contain' ? Math.min : Math.max
      const k = fit(imgRect.width / shown.width, imgRect.height / shown.height)
      const [posX = 50, posY = 50] = style.objectPosition.split(' ').map(parseFloat)
      return {
        x: imgRect.left - boxRect.left + ((imgRect.width - shown.width * k) * posX) / 100 + inFile.x * k,
        y: imgRect.top - boxRect.top + ((imgRect.height - shown.height * k) * posY) / 100 + inFile.y * k,
      }
    }

    const draw = () => {
      frame = 0
      if (!current) return
      const step = reduce ? 1 : 0.16
      current = { x: current.x + (target.x - current.x) * step, y: current.y + (target.y - current.y) * step }
      const centre = stoneOnScreen()
      const near = clamp(1 - Math.hypot(current.x - centre.x, current.y - centre.y) / 260, 0, 1)
      glow.style.transform = `translate(${current.x.toFixed(1)}px, ${current.y.toFixed(1)}px) scale(${(0.7 + 0.45 * near).toFixed(3)})`
      glow.style.opacity = lit ? (0.32 + 0.68 * near).toFixed(3) : '0'
      if (Math.abs(target.x - current.x) > 0.3 || Math.abs(target.y - current.y) > 0.3) {
        frame = requestAnimationFrame(draw)
      }
    }

    const aim = (clientX, clientY) => {
      const boxRect = box.getBoundingClientRect()
      target = reduce ? stoneOnScreen() : { x: clientX - boxRect.left, y: clientY - boxRect.top }
      current ??= target
      lit = true
      glow.style.transition = 'none'
      frame ||= requestAnimationFrame(draw)
    }

    const leave = () => {
      lit = false
      glow.style.transition = reduce ? 'none' : 'opacity 400ms ease'
      glow.style.opacity = '0'
    }

    box.addEventListener('pointermove', (event) => aim(event.clientX, event.clientY))
    box.addEventListener('pointerleave', leave)
    box.addEventListener('touchmove', (event) => event.touches[0] && aim(event.touches[0].clientX, event.touches[0].clientY), { passive: true })
    box.addEventListener('touchend', leave, { passive: true })
  }

  // ---- Piece photos: zoom ----------------------------------------------------------------------
  const zoomButtons = [...document.querySelectorAll('.gallery-zoom')]
  if (zoomButtons.length > 0) {
    const photos = zoomButtons.map((button) => {
      const img = button.parentElement.querySelector('img')
      // The largest file in the srcset is the whole photo, uncropped.
      const largest = img.srcset
        .split(',')
        .map((entry) => entry.trim().split(/\s+/))
        .sort((a, b) => parseInt(b[1]) - parseInt(a[1]))[0]
      return {
        src: largest ? largest[0] : img.src,
        alt: img.alt,
        caption: img.alt.split('. ').slice(1).join('. ') || img.alt,
        width: img.width,
        height: img.height,
        day: button.parentElement.classList.contains('gallery-day'),
      }
    })
    zoomButtons.forEach((button, index) => button.addEventListener('click', () => openZoom(index, button)))

    function openZoom(start, opener) {
      const MIN = 1
      const MAX = 3
      const many = photos.length > 1
      let index = start
      let scale = MIN

      const dialog = document.createElement('dialog')
      dialog.className = 'zoom-zoom'
      dialog.setAttribute('aria-modal', 'true')
      dialog.setAttribute('aria-label', 'Photo, zoomed')
      dialog.tabIndex = -1
      dialog.innerHTML = `
        <div class="zoom-bar">
          ${many ? '<p class="zoom-count"></p>' : ''}
          <div class="zoom-tools">
            <button type="button" class="zoom-button" data-act="out" aria-label="Zoom out">&minus;</button>
            <button type="button" class="zoom-button" data-act="in" aria-label="Zoom in">+</button>
            <button type="button" class="zoom-button" data-act="close">Close</button>
          </div>
        </div>
        <div class="zoom-stage"><div class="zoom-box"><img class="zoom-photo" alt=""></div></div>
        <div class="zoom-foot">
          ${many ? '<button type="button" class="zoom-button" data-act="prev">Previous</button>' : ''}
          <span class="zoom-caption"></span>
          ${many ? '<button type="button" class="zoom-button" data-act="next">Next</button>' : ''}
        </div>`
      const box = dialog.querySelector('.zoom-box')
      const photo = dialog.querySelector('.zoom-photo')
      if (reduce) photo.classList.add('zoom-still')

      const render = () => {
        const current = photos[index]
        photo.src = current.src
        photo.alt = current.alt
        photo.width = current.width
        photo.height = current.height
        photo.style.transform = `scale(${scale})`
        box.classList.toggle('zoom-day', current.day)
        dialog.querySelector('.zoom-caption').textContent = current.caption
        const count = dialog.querySelector('.zoom-count')
        if (count) count.textContent = `${index + 1} of ${photos.length}`
        dialog.querySelector('[data-act="out"]').setAttribute('aria-disabled', String(scale <= MIN))
        dialog.querySelector('[data-act="in"]').setAttribute('aria-disabled', String(scale >= MAX))
      }
      const setScale = (next) => {
        scale = clamp(next, MIN, MAX)
        render()
      }
      const show = (next) => {
        index = (next + photos.length) % photos.length
        scale = MIN
        render()
      }

      dialog.addEventListener('click', (event) => {
        const act = event.target.closest('[data-act]')?.dataset.act
        if (act === 'out') setScale(Math.ceil(scale) - 1)
        else if (act === 'in') setScale(Math.floor(scale) + 1)
        else if (act === 'close') dialog.close()
        else if (act === 'prev') show(index - 1)
        else if (act === 'next') show(index + 1)
      })
      dialog.querySelector('.zoom-stage').addEventListener('dblclick', () => setScale(scale > MIN ? MIN : 2))
      dialog.addEventListener('keydown', (event) => {
        if (event.key === 'Tab') {
          const buttons = [...dialog.querySelectorAll('button')]
          const at = buttons.indexOf(document.activeElement)
          if (event.shiftKey && at <= 0) {
            event.preventDefault()
            buttons[buttons.length - 1].focus()
          } else if (!event.shiftKey && (at === -1 || at === buttons.length - 1)) {
            event.preventDefault()
            buttons[0].focus()
          }
          return
        }
        if (event.key === 'ArrowRight' && many) show(index + 1)
        else if (event.key === 'ArrowLeft' && many) show(index - 1)
        else if (event.key === '+' || event.key === '=') setScale(Math.floor(scale) + 1)
        else if (event.key === '-') setScale(Math.ceil(scale) - 1)
        else return
        event.preventDefault()
      })

      // Two-finger pinch on touch screens.
      const touches = new Map()
      let pinch = null
      const spread = () => {
        const [a, b] = [...touches.values()]
        return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))
      }
      const stage = dialog.querySelector('.zoom-stage')
      stage.addEventListener('pointerdown', (event) => {
        if (event.pointerType !== 'touch') return
        touches.set(event.pointerId, { x: event.clientX, y: event.clientY })
        if (touches.size !== 2) return
        pinch = { spread: spread(), scale }
        photo.classList.add('zoom-still')
      })
      stage.addEventListener('pointermove', (event) => {
        if (!touches.has(event.pointerId)) return
        touches.set(event.pointerId, { x: event.clientX, y: event.clientY })
        if (pinch && touches.size === 2) setScale((pinch.scale * spread()) / pinch.spread)
      })
      const end = (event) => {
        touches.delete(event.pointerId)
        if (!pinch || touches.size === 2) return
        pinch = null
        if (!reduce) photo.classList.remove('zoom-still')
      }
      stage.addEventListener('pointerup', end)
      stage.addEventListener('pointercancel', end)

      dialog.addEventListener('close', () => {
        dialog.remove()
        opener.focus()
      })

      render()
      document.body.append(dialog)
      const from = opener.getBoundingClientRect()
      dialog.showModal()
      dialog.querySelector('[data-act="close"]').focus()
      if (reduce) return
      const to = box.getBoundingClientRect()
      if (!from.width || !to.width) return
      const dx = from.left + from.width / 2 - (to.left + to.width / 2)
      const dy = from.top + from.height / 2 - (to.top + to.height / 2)
      const k = Math.min(from.width / to.width, from.height / to.height)
      box.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${k})` }, { transform: 'none' }], {
        duration: 320,
        easing: 'cubic-bezier(.2,.7,.1,1)',
      })
      dialog.animate([{ backgroundColor: 'rgba(12, 54, 42, 0)' }, { backgroundColor: 'rgba(12, 54, 42, 1)' }], {
        duration: 200,
        easing: 'ease-out',
      })
      for (const part of dialog.querySelectorAll('.zoom-bar, .zoom-foot')) {
        part.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: 120, fill: 'backwards' })
      }
    }
  }
})()
