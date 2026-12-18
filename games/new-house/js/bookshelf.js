// Mira & Maia's Books: the big bookcase at the library. Every book on the kids-books site,
// on shelves by show (Bluey, Sofia the First, ...), with a search box and each kid's own
// "read again" row. The list and the covers are sealed with the family key in data/books.bin
// (made by tools/build_books.py); a book opens in the kids-books reader in a new tab.
(() => {
  let data = null;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const fold = s => String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’']/g, '');
  const STOP = new Set(['the', 'a', 'an', 'and', 'of', 'on', 'in', 'to', 'is', 'book', 'books']);
  const recentKey = () => 'newHouse.booksRecent.' + G.kid().id;
  const recent = () => { try { return JSON.parse(localStorage.getItem(recentKey())) || []; } catch (e) { return []; } };
  const remember = slug => { try { localStorage.setItem(recentKey(), JSON.stringify([slug, ...recent().filter(s => s !== slug)].slice(0, 12))); } catch (e) { } };

  G.openBookshelf = async (parent, onRead = () => { }) => {
    const v = G.html(`<div class="shelf-view"><div class="shelf-top">
        <button class="round-btn shelf-home hidden" title="All shelves">⬅️</button>
        <div class="shelf-title">📚 Mira &amp; Maia's Books</div>
        <label class="shelf-search hidden"><span>🔍</span><input type="search" placeholder="Find a book" autocomplete="off" spellcheck="false"></label>
        <button class="round-btn shelf-x" title="Close">✖</button></div>
      <div class="shelf-body"><div class="shelf-wait">📚</div></div></div>`);
    parent.appendChild(v); G.beepQuiet();
    const body = G.$('.shelf-body', v), input = G.$('input', v), home = G.$('.shelf-home', v);
    v.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') close(); });
    v.addEventListener('keyup', e => e.stopPropagation());
    v.addEventListener('click', e => e.stopPropagation());
    const close = () => { G.hush(); v.remove(); };
    G.$('.shelf-x', v).onclick = () => { G.sfx.tap(); close(); };

    if (!data) data = await G.unseal('data/books.bin');
    if (!v.isConnected) return;
    if (!data) {
      body.innerHTML = `<div class="shelf-locked"><div>🔒</div><p>${esc(G.T('shelf.locked'))}</p></div>`;
      G.say(G.T('shelf.locked'));
      return;
    }
    G.$('.shelf-search', v).classList.remove('hidden');
    const all = [];
    data.shelves.forEach(sh => sh.sections.forEach(sec => sec.books.forEach(b => { b.sec = sec; b.key = fold(`${b.title} ${b.sub} ${sec.name}`); all.push(b); })));
    const bySlug = new Map(all.map(b => [b.slug, b]));

    const card = (b, tag) => `<button class="sb-book${b.tall ? ' tall' : ''}" data-slug="${esc(b.slug)}" style="--c:${b.sec.color}">
        <img src="${b.cover}" alt="" loading="lazy" draggable="false"><b>${esc(b.short)}</b>${b.sub ? `<i>${esc(b.sub)}</i>` : ''}${tag ? `<em>${b.sec.icon} ${esc(b.sec.name)}</em>` : ''}</button>`;
    const grid = (list, tag) => `<div class="sb-grid">${list.map(b => card(b, tag)).join('')}</div>`;
    const wire = () => G.$$('.sb-book', body).forEach(n => n.onclick = () => pick(bySlug.get(n.dataset.slug)));

    function shelves() {
      home.classList.add('hidden'); body.scrollTop = 0;
      const mine = recent().map(s => bySlug.get(s)).filter(Boolean);
      body.innerHTML = (mine.length ? `<h3>⭐ ${esc(G.T('shelf.again'))}</h3>${grid(mine.slice(0, 8), true)}` : '')
        + data.shelves.map(sh => `<h3>${esc(sh.shelf)}</h3><div class="sb-secs">${sh.sections.map((s, i) => `<button class="sb-sec" data-k="${esc(s.name)}" style="--c:${s.color}">
            <span class="sb-fan">${s.books.slice(0, 3).map(b => `<img src="${b.cover}" alt="" draggable="false">`).join('')}</span>
            <span class="sb-name"><span class="sb-icon">${s.icon}</span>${esc(s.name)}</span><span class="sb-n">${s.books.length} ${s.books.length === 1 ? 'book' : 'books'}</span></button>`).join('')}</div>`).join('');
      G.$$('.sb-sec', body).forEach(n => n.onclick = () => { G.sfx.tap(); section(all.find(b => b.sec.name === n.dataset.k).sec); });
      wire();
    }
    function section(sec) {
      input.value = ''; home.classList.remove('hidden'); body.scrollTop = 0;
      body.innerHTML = `<h2 style="--c:${sec.color}"><span>${sec.icon}</span> ${esc(sec.name)}</h2>${grid(sec.books)}`;
      wire(); G.say(sec.name);
    }
    function search() {
      const words = fold(input.value).split(/[^\p{L}\p{N}]+/u).filter(w => w && !STOP.has(w));
      if (!words.length) return shelves();
      home.classList.remove('hidden'); body.scrollTop = 0;
      // best matches first: a book with every word, then the ones with fewer (so "shanghai boat" still finds the Huangpu book)
      const hits = all.map(b => [b, words.filter(w => b.key.includes(w)).length]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]).map(([b]) => b);
      body.innerHTML = hits.length ? `<h3>${hits.length} ${hits.length === 1 ? 'book' : 'books'}</h3>${grid(hits, true)}` : `<div class="shelf-none">🤔 ${esc(G.T('shelf.none'))}</div>`;
      wire();
    }
    // a book pops up big with its name read out, and a big button to open it
    function pick(b) {
      G.sfx.sparkle();
      const pop = G.html(`<div class="sb-pop"><div class="sb-pop-card" style="--c:${b.sec.color}"><img src="${b.cover}" alt="" draggable="false">
          <div class="sb-pop-t">${esc(b.short)}</div>${b.sub ? `<div class="sb-pop-s">${esc(b.sub)}</div>` : ''}<div class="sb-pop-m">${b.sec.icon} ${esc(b.sec.name)} · ${b.pages} ${b.pages === 1 ? 'page' : 'pages'}</div>
          <button class="sb-read">📖 Read it!</button></div><button class="round-btn sb-pop-x" title="Close">✖</button></div>`);
      v.appendChild(pop);
      const shut = () => { G.hush(); pop.remove(); };
      pop.onclick = e => { if (e.target === pop) shut(); };
      G.$('.sb-pop-x', pop).onclick = () => { G.sfx.tap(); shut(); };
      G.$('img', pop).onclick = () => G.say(b.short);
      G.$('.sb-read', pop).onclick = () => {
        window.open(data.site + 'reader.html?book=' + encodeURIComponent(b.slug), '_blank');
        remember(b.slug); onRead(b.slug); G.sfx.great();
        shut(); G.say(G.T('shelf.read'));
      };
      G.say(b.sub ? `${b.short}. ${b.sub}` : b.short);
    }

    input.addEventListener('input', search);
    home.onclick = () => { G.sfx.tap(); input.value = ''; shelves(); };
    shelves();
    G.say(G.T('shelf.open'));
  };
})();
