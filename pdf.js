// POLICE DU RAPPORT : Arial (Liberation Sans embarquee via fonts_arial.js),
// comme les devis, factures et bons. Repli automatique sur Helvetica si le
// fichier de police n'est pas charge — les largeurs sont identiques, la mise
// en page ne bouge pas.
// Une case « vide » d'un éditeur enrichi contient en réalité des <div><br></div>.
// Ce contrôle dit si, une fois le code retiré, il reste quelque chose à imprimer.
function _pdfVide(t) {
  return !String(t == null ? '' : t)
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;|&#xa0;/gi, ' ')
    .replace(/[\s\u00a0\u200b\u200c\ufeff]+/g, '')
    .length;
}
function _rapFont() {
  try { return (typeof _PDFF === 'function') ? _PDFF('normal') : 'helvetica'; }
  catch (e) { return 'helvetica'; }
}
/* ============================================================
   DERATEK — Génération PDF v2.0
   Utilise jsPDF (inclus via CDN dans index.html)
   ============================================================ */

function generatePDF(rapport, statut) {
  try {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const W = 210, M = 14, CW = W - M*2;
    let y = 0;

    // Nettoie un texte avant rendu PDF : ne conserve que les caractères que la police
    // standard (WinAnsi) sait afficher. Les espaces typographiques (insécables, fines…),
    // tirets exotiques, marques de format et caractères invisibles — souvent introduits par
    // la correction IA en français — faussent le calcul de largeur et font déborder / parasitent
    // le texte du PDF. On les normalise ou on les supprime ici, une bonne fois pour toutes.
    function _sanPdf(text) {
      return String(text == null ? '' : text)
        .replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, ' ')
        .replace(/[\u2010\u2011\u2012\u2015]/g, '-')
        .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF\u00AD]/g, '')
        .replace(/[^\u0000-\u00FF\u0152\u0153\u0160\u0161\u0178\u017D\u017E\u0192\u02C6\u02DC\u2013\u2014\u2018\u2019\u201A\u201C\u201D\u201E\u2020\u2021\u2022\u2026\u2030\u2039\u203A\u20AC\u2122]/g, '')
        .replace(/^[ \t]*#{1,6}[ \t]*/gm, '')   // dieses de titre Markdown (### ...)
        .replace(/[ \t]+/g, ' ');
    }

    // Convertit un contenu HTML (issu de l'éditeur enrichi) en texte balisé :
    // gras → **…**, couleur → ⟦c:RRGGBB⟧…⟦/c⟧, retours à la ligne préservés.
    // Un texte hérité (sans balise, avec juste des **) passe inchangé.
    function _htmlToMarked(s) {
      s = String(s == null ? '' : s);
      if (!/<(b|strong|span|font|br|div|p|i|em|u)\b|<\/(b|strong|span|font|div|p|i|em|u)>/i.test(s)) return s.replace(/^[ \t]*#{1,6}[ \t]*/gm, ''); // legacy (dièses retirés)
      const hex = v => {
        v = String(v || '').trim();
        let m = v.match(/#([0-9a-f]{6})/i); if (m) return m[1].toLowerCase();
        m = v.match(/#([0-9a-f]{3})/i); if (m) return m[1].split('').map(c => c + c).join('').toLowerCase();
        m = v.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
        if (m) return [1, 2, 3].map(i => (+m[i]).toString(16).padStart(2, '0')).join('');
        return '';
      };
      return s
        .replace(/<span[^>]*font-weight\s*:\s*(?:bold|[6-9]00)[^>]*>([\s\S]*?)<\/span>/gi, '<b>$1</b>')
        .replace(/<(br)\s*\/?>/gi, '\n')
        .replace(/<\/(div|p)>/gi, '\n')
        .replace(/<(div|p)\b[^>]*>/gi, '')
        .replace(/<(b|strong)\b[^>]*>/gi, '**').replace(/<\/(b|strong)>/gi, '**')
        .replace(/<span\b[^>]*color\s*:\s*([^;"'>]+)[^>]*>/gi, (m0, col) => { const h = hex(col); return h ? '⟦c:' + h + '⟧' : ''; })
        .replace(/<font\b[^>]*color\s*=\s*["']?([^"'>\s]+)[^>]*>/gi, (m0, col) => { const h = hex(col); return h ? '⟦c:' + h + '⟧' : ''; })
        .replace(/<\/(span|font)>/gi, '⟦/c⟧')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&#39;|&apos;/gi, "'").replace(/&quot;/gi, '"')
        .replace(/^[ \t]*#{1,6}[ \t]*/gm, '');   // retire les dièses de titre Markdown (### …)
    }
    const _hex2rgb = h => [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];

    // Découpe un texte (marqueurs **gras** et ⟦c:hex⟧couleur⟦/c⟧) en lignes qui tiennent
    // dans maxW. Chaque ligne est un tableau de segments {t, b, c} (c = [r,g,b] ou null).
    function _wrapBold(text, maxW) {
      const measure = (t, b) => { doc.setFont(_rapFont(), b ? 'bold' : 'normal'); return doc.getTextWidth(t); };
      const spaceW = measure(' ', false);
      const lines = [];
      _htmlToMarked(text).split('\n').forEach(para => {
        // 1) parse des runs gras/normal + couleur
        const runs = []; let bold = false, color = null, buf = '';
        const push = () => { if (buf) { runs.push({ t: buf, b: bold, c: color }); buf = ''; } };
        for (let i = 0; i < para.length; i++) {
          if (para[i] === '*' && para[i + 1] === '*') { push(); bold = !bold; i++; continue; }
          if (para[i] === '⟦') {
            const close = para.indexOf('⟧', i);
            if (close > i) {
              const tok = para.slice(i + 1, close);
              if (tok === '/c') { push(); color = null; i = close; continue; }
              const mc = tok.match(/^c:([0-9a-f]{6})$/i);
              if (mc) { push(); color = _hex2rgb(mc[1]); i = close; continue; }
            }
          }
          buf += para[i];
        }
        push();
        // 2) découpe en mots (les espaces sont des séparateurs)
        const words = []; let cur = null;
        runs.forEach(r => {
          r.t.split(/(\s+)/).forEach(p => {
            if (p === '') return;
            if (/^\s+$/.test(p)) { if (cur) { words.push(cur); cur = null; } words.push({ space: true }); }
            else { if (!cur) cur = { segs: [], w: 0 }; cur.segs.push({ t: p, b: r.b, c: r.c }); cur.w += measure(p, r.b); }
          });
        });
        if (cur) words.push(cur);
        // 3) remplissage glouton
        let line = [], lineW = 0, pendingSpace = false;
        const flush = () => { lines.push(line); line = []; lineW = 0; pendingSpace = false; };
        words.forEach(w => {
          if (w.space) { if (line.length) pendingSpace = true; return; }
          if (w.w > maxW) { // mot plus long que la largeur → coupe caractère par caractère
            if (line.length) flush();
            let chunk = { segs: [], w: 0 };
            w.segs.forEach(sg => {
              for (const ch of sg.t) {
                const cw = measure(ch, sg.b);
                if (chunk.w + cw > maxW && chunk.w > 0) { lines.push(chunk.segs); chunk = { segs: [], w: 0 }; }
                const last = chunk.segs[chunk.segs.length - 1];
                if (last && last.b === sg.b && last.c === sg.c) last.t += ch; else chunk.segs.push({ t: ch, b: sg.b, c: sg.c });
                chunk.w += cw;
              }
            });
            line = chunk.segs.slice(); lineW = chunk.w; pendingSpace = false;
            return;
          }
          const addW = (pendingSpace ? spaceW : 0) + w.w;
          if (lineW + addW > maxW && line.length) { flush(); line.push(...w.segs); lineW = w.w; pendingSpace = false; return; }
          if (pendingSpace) { line.push({ t: ' ', b: false, c: null }); lineW += spaceW; pendingSpace = false; }
          line.push(...w.segs); lineW += w.w;
        });
        flush(); // fin de paragraphe (préserve les lignes vides)
      });
      return lines;
    }
    // Dessine une ligne enrichie (segments {t,b,c}) — gère gras/normal et couleur.
    function _drawRichLine(segs, x, y2) {
      let cx = x;
      segs.forEach(sg => {
        if (!sg.t) return;
        doc.setFont(_rapFont(), sg.b ? 'bold' : 'normal');
        if (sg.c) doc.setTextColor(sg.c[0], sg.c[1], sg.c[2]); else doc.setTextColor(0);
        doc.text(sg.t, cx, y2);
        cx += doc.getTextWidth(sg.t);
      });
      doc.setTextColor(0);
    }

    // Couleurs
    const C = {
      navy:   [26,  39,  68],
      red:    [230, 57,  70],
      white:  [255, 255, 255],
      gray:   [249, 250, 251],
      border: [229, 231, 235],
      text:   [31,  41,  55],
      muted:  [107, 114, 128],
      green:  [45,  158, 107],
      orange: [244, 166, 35],
    };

    // ── HEADER (même style que le rapport rongeurs) ─────────
    const _co = (typeof DERATEK_CONFIG !== 'undefined' && DERATEK_CONFIG.company) ? DERATEK_CONFIG.company : {};
    const R = W - M;
    const logoW = 62, logoH = logoW * 199 / 900, logoY = 13;
    const headerFiletY = logoY + logoH + 5;
    let logoOk = false;
    if (typeof LOGO_B64 !== 'undefined' && LOGO_B64) {
      try { doc.addImage(LOGO_B64, 'PNG', M, logoY, logoW, logoH); logoOk = true; } catch (e) { logoOk = false; }
    }
    if (!logoOk) {
      doc.setFont(_rapFont(), 'bold'); doc.setFontSize(20); doc.setTextColor(...C.navy);
      doc.text('DERATEK', M, 23);
    }
    const cy0 = logoY + 4;
    doc.setFont(_rapFont(), 'normal'); doc.setFontSize(8.5); doc.setTextColor(70);
    [_co.rue, ((_co.npa || '') + ' ' + (_co.ville || '')).trim(), 'Tél. ' + (_co.tel || '')].forEach((l, i) => { if (l) doc.text(String(l), 90, cy0 + i * 4.4); });
    [_co.email, _co.tva].forEach((l, i) => { if (l) doc.text(String(l), 150, cy0 + i * 4.4); });
    doc.setTextColor(...C.navy);
    try { doc.textWithLink('www.deratek.ch', 150, cy0 + 2 * 4.4, { url: 'https://www.deratek.ch' }); } catch (e) { doc.text('www.deratek.ch', 150, cy0 + 2 * 4.4); }
    doc.setTextColor(0);
    doc.setDrawColor(200, 205, 213); doc.setLineWidth(0.4); doc.line(M, headerFiletY, R, headerFiletY);
    doc.setFont(_rapFont(), 'bold'); doc.setFontSize(10); doc.setTextColor(...C.navy);
    doc.text((_co.ville || 'Neuchâtel') + ', le ' + (fmtDate(rapport.date) || ''), R, headerFiletY + 5, { align: 'right' });
    doc.setFont(_rapFont(), 'normal'); doc.setTextColor(0);

    // ── BANDEAU TITRE (navy) ─────────────────────────────────
    y = headerFiletY + 9;
    doc.setFillColor(...C.navy);
    doc.roundedRect(M, y, CW, 16, 2, 2, 'F');
    doc.setFont(_rapFont(), 'bold'); doc.setFontSize(14); doc.setTextColor(255, 255, 255);
    doc.text("RAPPORT D'INTERVENTION", M + 6, y + 6.8);
    doc.setFont(_rapFont(), 'normal'); doc.setFontSize(9.5); doc.setTextColor(225, 228, 238);
    doc.text('N° ' + (rapport.id || '') + (rapport.noint ? '   -   Bon ' + rapport.noint : ''), M + 6, y + 12.4);
    doc.setFont(_rapFont(), 'bold'); doc.setFontSize(10.5); doc.setTextColor(255, 255, 255);
    doc.text(fmtDate(rapport.date) || '', R - 6, y + 6.8, { align: 'right' });
    doc.setTextColor(0);
    y += 21;

    // ── HELPERS ──────────────────────────────────────────────
    function checkPage(needed = 20) {
      // Le footer est à 285 : on peut remplir jusqu'à ~278 avant de paginer
      if (y + needed > 278) { doc.addPage(); y = 15; }
    }

    function sTitle(title) {
      checkPage(14);
      // Fond en dégradé bleu (foncé → clair) simulé par fines bandes verticales
      const h = 7, steps = 60;
      const c1 = [26, 39, 68];    // navy foncé (gauche)
      const c2 = [59, 130, 246];  // bleu clair (droite)
      for (let i = 0; i < steps; i++) {
        const t = i / (steps - 1);
        const r = Math.round(c1[0] + (c2[0] - c1[0]) * t);
        const g = Math.round(c1[1] + (c2[1] - c1[1]) * t);
        const b = Math.round(c1[2] + (c2[2] - c1[2]) * t);
        doc.setFillColor(r, g, b);
        doc.rect(M + (CW * i / steps), y, CW / steps + 0.5, h, 'F');
      }
      doc.setTextColor(255, 255, 255);
      doc.setFont(_rapFont(), 'bold');
      doc.setFontSize(7.5);
      doc.text(title.toUpperCase(), M + 3, y + 4.8);
      y += 10;
    }

    function row(key, val, shade) {
      if (!val) return;
      doc.setFont(_rapFont(), 'normal');
      doc.setFontSize(8.5);
      const valLines = doc.splitTextToSize(_sanPdf(val), CW - 6);
      const rowH = Math.max(8, valLines.length * 5 + 5);
      checkPage(rowH + 2);
      if (shade) { doc.setFillColor(249, 250, 251); doc.rect(M, y, CW, rowH, 'F'); }
      // Clé en gris petit au-dessus
      doc.setTextColor(...C.muted);
      doc.setFontSize(7.5);
      doc.text(String(key).toUpperCase(), M + 2, y + 4);
      // Valeur en dessous alignée à gauche
      doc.setFont(_rapFont(), 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...C.text);
      doc.text(valLines, M + 2, y + 9);
      doc.setDrawColor(...C.border);
      doc.line(M, y + rowH, M + CW, y + rowH);
      y += rowH;
    }

    // Affiche une liste de paires {key,val} sur DEUX colonnes
    function rows2col(pairs) {
      const items = (pairs || []).filter(p => p && p.val);
      if (!items.length) return;
      const colW = (CW - 6) / 2;          // largeur d'une colonne
      const gap = 6;                       // espace entre colonnes
      const colTextW = colW - 6;
      for (let i = 0; i < items.length; i += 2) {
        const left = items[i];
        const right = items[i + 1];
        const lLines = doc.splitTextToSize(_sanPdf(left.val), colTextW);
        const rLines = right ? doc.splitTextToSize(_sanPdf(right.val), colTextW) : [];
        const cellH = Math.max(8, lLines.length * 5 + 5, rLines.length * 5 + 5);
        checkPage(cellH + 2);
        const shade = (Math.floor(i / 2) % 2 === 1);
        // Fond grisé sur toute la largeur (évite le décrochage entre colonnes)
        if (shade) { doc.setFillColor(249, 250, 251); doc.rect(M, y, CW, cellH, 'F'); }
        const drawCell = (it, lines, x) => {
          doc.setTextColor(...C.muted); doc.setFont(_rapFont(),'normal'); doc.setFontSize(7.5);
          doc.text(String(it.key).toUpperCase(), x + 2, y + 4);
          doc.setFont(_rapFont(),'bold'); doc.setFontSize(8.5); doc.setTextColor(...C.text);
          doc.text(lines, x + 2, y + 9);
        };
        drawCell(left, lLines, M);
        if (right) drawCell(right, rLines, M + colW + gap);
        doc.setDrawColor(...C.border);
        doc.line(M, y + cellH, M + CW, y + cellH);
        y += cellH;
      }
    }

    function textBox(text, bgColor) {
      if (_pdfVide(text)) return;
      doc.setFont(_rapFont(), 'normal');
      doc.setFontSize(9);
      const maxW = CW - 10;
      const clean = _sanPdf(text);
      // Lignes enrichies (gras inline via **…**), déjà coupées à la largeur utile.
      const lines = _wrapBold(clean, maxW);
      const lineH = 5;
      const padding = 8;
      const pageBottom = 285;      // bas de page A4 en mm
      const usableH = pageBottom - 15 - padding; // hauteur de texte sur une page entière
      const maxLinesPerPage = Math.floor(usableH / lineH);

      // Découpe le texte en "morceaux" qui tiennent chacun sur une page,
      // en commençant par remplir la place restante sur la page courante.
      let idx = 0;
      let firstChunk = true;
      while (idx < lines.length) {
        // Place réellement disponible sur la page courante
        let avail = pageBottom - y - padding;
        let linesFit = Math.floor(avail / lineH);
        // Si presque rien ne rentre (< 3 lignes), on passe à la page suivante
        if (linesFit < 3 && (lines.length - idx) > linesFit) {
          doc.addPage(); y = 15;
          avail = pageBottom - y - padding;
          linesFit = Math.floor(avail / lineH);
        }
        const take = Math.min(linesFit, maxLinesPerPage, lines.length - idx);
        const chunk = lines.slice(idx, idx + take);
        const h = chunk.length * lineH + padding;
        if (bgColor) doc.setFillColor(...bgColor); else doc.setFillColor(249, 250, 251);
        doc.roundedRect(M, y, CW, h, 2, 2, 'F');
        doc.setDrawColor(...C.border);
        doc.roundedRect(M, y, CW, h, 2, 2, 'S');
        doc.setTextColor(...C.text);
        chunk.forEach((segs, li) => _drawRichLine(segs, M + 4, y + 6 + li * lineH));
        y += h + 4;
        idx += take;
        firstChunk = false;
        if (idx < lines.length) { doc.addPage(); y = 15; }
      }
    }

    function colorPill(label, value, bg, textColor, x, w) {
      doc.setFillColor(...bg);
      doc.roundedRect(x, y, w, 18, 3, 3, 'F');
      doc.setTextColor(...textColor);
      doc.setFont(_rapFont(), 'bold');
      doc.setFontSize(7);
      doc.text(label.toUpperCase(), x + 4, y + 5.5);
      doc.setFontSize(12);
      doc.text(String(value || '—'), x + 4, y + 14);
    }

    function tag(text, x, tagY, bg, tc) {
      const tw = doc.getTextWidth(text) + 6;
      doc.setFillColor(...bg);
      doc.roundedRect(x, tagY, tw, 6, 1, 1, 'F');
      doc.setTextColor(...tc);
      doc.setFont(_rapFont(), 'bold');
      doc.setFontSize(7.5);
      doc.text(text, x + 3, tagY + 4.2);
      return tw + 3;
    }

    // ── INFOS GÉNÉRALES (deux colonnes) ──────────────────────
    sTitle('Informations générales');
    const adresseFull = ((rapport.adresse||'') + (rapport.npa?' '+rapport.npa:'') + (rapport.ville?' '+rapport.ville:'')).trim();
    // Adresse d'intervention = la rue (adresse/NPA/ville) ; à défaut, l'adresse du locataire.
    const interAdr = adresseFull || (rapport.locataireAdresse || '');
    // Case Client = nom de la gérance + SON adresse (l'adresse de la gérance, pas celle d'intervention)
    const clientBloc = (rapport.clientNom || '') + (rapport.clientAdresse ? '\n' + rapport.clientAdresse : '');
    const infoPairs = [
      { key: 'Client',                val: clientBloc },
      { key: 'N° Bon de commande',    val: rapport.bonCommande },
      { key: "Adresse d'intervention", val: interAdr },
      { key: (rapport.contactRole && rapport.contactRole !== 'Contact') ? rapport.contactRole : 'Contact',
        val: String(rapport.contact || '').replace(/^\[ROLE:[^\]]*\]/, '').trim() },
      { key: 'Téléphone',             val: rapport.tel },
      { key: 'Email',                 val: rapport.email },
    ];
    if (rapport.locataire) {
      infoPairs.push({ key: 'Locataire', val: rapport.locataire });
      infoPairs.push({ key: 'Tél. locataire', val: rapport.locataireTel });
      infoPairs.push({ key: 'Email locataire', val: rapport.locataireEmail });
      // Si l'adresse du locataire est en réalité une description du logement (appt/étage),
      // on la garde séparément pour ne pas la confondre avec la rue d'intervention.
      if (rapport.locataireAdresse && rapport.locataireAdresse !== interAdr) {
        infoPairs.push({ key: 'Logement', val: rapport.locataireAdresse });
      }
    }
    infoPairs.push({ key: 'Bâtiment',       val: rapport.batiment });
    infoPairs.push({ key: 'Localisation',   val: rapport.localisation });
    infoPairs.push({ key: 'N° Intervention', val: rapport.noint });
    rows2col(infoPairs);
    y += 5;

    // ── NUISIBLES & NIVEAU  +  TRAITEMENT (bandeau partagé 2 colonnes) ──
    const tLabels = {
      't-pulv':'Pulvérisation','t-vapeur':'Vapeur','t-thermique':'Thermique',
      't-injection':'Injection','t-appats':'Appâts/pièges','t-monitoring':'Monitoring',
      't-desinfect':'Désinfection','t-flocage':'Flocage','t-gel':'Gel','t-poudre':'Poudre',
      't-fumigation':'Fumigation','t-pose':'Pièges mécaniques',
      't-appatage':"Boîtes d'appâtage sécurisées",'t-rodenticide':'Rodenticides professionnels',
      't-racumin':'Racumin','t-talonwax':'Talonwax injection',
      't-gel-fl':"Application de gels professionnels — Fourmis Lasius",
      't-gel-fe':"Application de gels professionnels — Fourmis emarginatus",
      't-gel-ff':"Application de gels professionnels — Fourmis flavus",
      't-gel-fp':"Application de gels professionnels — Fourmis pharaon",
      't-gel-bg':"Application de gels professionnels — Blattes germanique",
      't-gel-ba':"Application de gels professionnels — Blattes américaine",
      't-gel-bo':"Application de gels professionnels — Blattes orientale",
      't-gel-br':"Application de gels professionnels — Blattes rayées",'t-rep-rong':"Répulsif professionnel contre les rongeurs",'t-rep-fouine':"Répulsif professionnel contre les fouines",'t-solentra':"Solentra",'t-talon':"Talon Wax (blocs d'appât)"
    };
    const methodes = (rapport.traitement||[]).map(t => tLabels[t]||t);
    checkPage(40);
    const colW = (CW - 6) / 2;
    const xL = M, xR = M + colW + 6;
    // Bandeau dégradé partagé avec deux titres
    {
      const h = 7, steps = 60, c1 = [26,39,68], c2 = [59,130,246];
      for (let i = 0; i < steps; i++) {
        const t = i/(steps-1);
        doc.setFillColor(Math.round(c1[0]+(c2[0]-c1[0])*t), Math.round(c1[1]+(c2[1]-c1[1])*t), Math.round(c1[2]+(c2[2]-c1[2])*t));
        doc.rect(M + (CW*i/steps), y, CW/steps + 0.5, h, 'F');
      }
      doc.setTextColor(255,255,255); doc.setFont(_rapFont(),'bold'); doc.setFontSize(7.5);
      doc.text("NUISIBLES & NIVEAU", xL + 3, y + 4.8);
      doc.text("TRAITEMENT APPLIQUÉ", xR + 3, y + 4.8);
      y += 10;
    }
    const yTop = y;
    // ----- Colonne GAUCHE : nuisibles + niveau + superficie -----
    let yL = yTop;
    const nuisibles = rapport.nuisibles || [];
    if (nuisibles.length) {
      let tagX = xL;
      nuisibles.forEach(n => {
        if (tagX + doc.getTextWidth(n) + 12 > xL + colW) { yL += 9; tagX = xL; }
        const tw = doc.getTextWidth(n) + 6;
        doc.setFillColor(...C.red); doc.roundedRect(tagX, yL, tw, 6, 1, 1, 'F');
        doc.setTextColor(...C.white); doc.setFont(_rapFont(),'bold'); doc.setFontSize(7.5);
        doc.text(n, tagX + 3, yL + 4.2);
        tagX += tw + 3;
      });
      yL += 9;
    }
    if (rapport.niveau) {
      doc.setFillColor(255,240,240); doc.roundedRect(xL, yL, colW, 11, 2, 2, 'F');
      doc.setTextColor(...C.muted); doc.setFont(_rapFont(),'normal'); doc.setFontSize(7); doc.text("NIVEAU D'INFESTATION", xL+3, yL+4);
      doc.setTextColor(...C.red); doc.setFont(_rapFont(),'bold'); doc.setFontSize(9); doc.text(String(rapport.niveau), xL+3, yL+9);
      yL += 13;
    }
    if (rapport.superficie || rapport.pieces) {
      const supText = (rapport.superficie ? rapport.superficie + ' m²' : '—') + (rapport.pieces ? ' / ' + rapport.pieces + ' pièce(s)' : '');
      doc.setFillColor(255,248,230); doc.roundedRect(xL, yL, colW, 11, 2, 2, 'F');
      doc.setTextColor(...C.muted); doc.setFont(_rapFont(),'normal'); doc.setFontSize(7); doc.text('SUPERFICIE / PIÈCES', xL+3, yL+4);
      doc.setTextColor(176,120,0); doc.setFont(_rapFont(),'bold'); doc.setFontSize(9); doc.text(supText, xL+3, yL+9);
      yL += 13;
    }
    // ----- Colonne DROITE : méthodes de traitement -----
    let yR = yTop;
    if (methodes.length) {
      methodes.forEach(m => {
        const lines = doc.splitTextToSize('• ' + m, colW - 4);
        doc.setTextColor(30,64,175); doc.setFont(_rapFont(),'bold'); doc.setFontSize(8.5);
        doc.text(lines, xR + 2, yR + 4);
        yR += lines.length * 4.5 + 1.5;
      });
    } else {
      doc.setTextColor(...C.muted); doc.setFont(_rapFont(),'normal'); doc.setFontSize(8.5);
      doc.text('—', xR + 2, yR + 4); yR += 6;
    }
    // On reprend sous la plus longue des deux colonnes
    y = Math.max(yL, yR) + 3;
    if (rapport.zones) { row('Zones touchées', rapport.zones, false); y += 3; }

    // ── PASSAGES / DATES D'INTERVENTION ──────────────────────
    const _datesInt = Array.isArray(rapport.datesInterv) ? rapport.datesInterv.filter(Boolean) : [];
    if (rapport.nbPassages || _datesInt.length) {
      if (rapport.nbPassages) row('Nombre de passages', String(rapport.nbPassages), false);
      if (_datesInt.length) row("Dates d'intervention", _datesInt.map(d => fmtDate(d)).join(', '), false);
      y += 3;
    }

    // ── OBSERVATIONS ─────────────────────────────────────────
    // Sécurité : retire d'éventuels marqueurs internes restés dans la description
    const _obs = String(rapport.description || '')
      .replace(/\s*\[NBPASS:[^\]]*\]/g, '').replace(/\s*\[DATESINT:[^\]]*\]/g, '')
      .replace(/\s*\[LOC:[^\]]*\]/g, '').replace(/\s*\[ARCHIVE\]/g, '').trim();
    // Case laissée vide : ni le bandeau ni le cadre ne sont imprimés.
    if (!_pdfVide(_obs)) { sTitle('Observations sur place'); textBox(_obs); }
    if (!_pdfVide(rapport.origine)) {
      checkPage(15);
      doc.setFont(_rapFont(), 'bold'); doc.setFontSize(8); doc.setTextColor(...C.muted);
      doc.text('ORIGINE PROBABLE', M, y + 4);
      y += 7;
      textBox(rapport.origine);
    }
    if (!_pdfVide(rapport.contraintes)) {
      checkPage(15);
      doc.setFont(_rapFont(), 'bold'); doc.setFontSize(8); doc.setTextColor(...C.muted);
      doc.text('CONTRAINTES', M, y + 4);
      y += 7;
      textBox(rapport.contraintes);
    }
    y += 3;

    // ── PRODUITS & MATÉRIELS (le traitement appliqué est déjà au-dessus) ──
    // Produits
    const produits = rapport.produits || [];
    if (produits.length) {
      checkPage(10 + produits.length * 8);
      doc.setFont(_rapFont(), 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...C.navy);
      doc.text('Produits utilisés :', M, y);
      y += 5;
      // En-tête tableau
      doc.setFillColor(...C.navy);
      doc.rect(M, y, CW, 7, 'F');
      doc.setTextColor(...C.white);
      doc.setFont(_rapFont(), 'bold');
      doc.setFontSize(8);
      doc.text('Produit', M + 3, y + 4.8);
      doc.text('Dosage', M + 80, y + 4.8);
      doc.text('Zone', M + 130, y + 4.8);
      y += 7;
      produits.forEach((p, i) => {
        checkPage(8);
        if (i % 2 === 0) { doc.setFillColor(249, 250, 251); doc.rect(M, y, CW, 7, 'F'); }
        doc.setTextColor(...C.text);
        doc.setFont(_rapFont(), 'bold');
        doc.setFontSize(8.5);
        doc.text(p.nom || '—', M + 3, y + 4.8);
        doc.setFont(_rapFont(), 'normal');
        doc.text(p.dosage || '—', M + 80, y + 4.8);
        doc.text(p.zone || '—', M + 130, y + 4.8);
        doc.setDrawColor(...C.border);
        doc.line(M, y+7, M+CW, y+7);
        y += 7;
      });
      y += 5;
    }

    // Matériels posés
    const materiels = rapport.materiels || [];
    if (materiels.length) {
      checkPage(10 + materiels.length * 8);
      doc.setFont(_rapFont(), 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...C.navy);
      doc.text('Matériel posé :', M, y);
      y += 5;
      doc.setFillColor(...C.navy);
      doc.rect(M, y, CW, 7, 'F');
      doc.setTextColor(...C.white);
      doc.setFont(_rapFont(), 'bold');
      doc.setFontSize(8);
      doc.text('Matériel', M + 3, y + 4.8);
      doc.text('Qté', M + 110, y + 4.8);
      doc.text('Emplacement', M + 130, y + 4.8);
      y += 7;
      materiels.forEach((m, i) => {
        checkPage(8);
        if (i % 2 === 0) { doc.setFillColor(249, 250, 251); doc.rect(M, y, CW, 7, 'F'); }
        doc.setTextColor(...C.text);
        doc.setFont(_rapFont(), 'bold'); doc.setFontSize(8.5);
        doc.text(m.nom || '—', M + 3, y + 4.8);
        doc.setFont(_rapFont(), 'normal');
        doc.text(String(m.qte || '—'), M + 110, y + 4.8);
        doc.text(m.zone || '—', M + 130, y + 4.8);
        doc.setDrawColor(...C.border);
        doc.line(M, y+7, M+CW, y+7);
        y += 7;
      });
      y += 3;
    }
    if (rapport.materielComment) { textBox(rapport.materielComment); y += 3; }

    if (rapport.precautions && rapport.showPrecautions !== false) {
      checkPage(20);
      doc.setFillColor(255, 248, 230);
      doc.roundedRect(M, y, CW, 6, 2, 2, 'F');
      doc.setFont(_rapFont(), 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(146, 64, 0);
      doc.text('⚠ PRÉCAUTIONS TRANSMISES AU CLIENT', M + 3, y + 4);
      y += 8;
      textBox(rapport.precautions, [255, 248, 230]);
    }
    y += 3;

    // ── PHOTOS avec commentaires (avant Résultat & Recommandations) ──
    const photos = rapport.photos || window._currentPhotos || [];
    const photoComments = rapport.photoComments || [];
    const validPhotos = photos.filter(p => p);
    if (validPhotos.length) {
      // Pas de saut de page forcé : on enchaîne, et on ne change de page que si besoin
      checkPage(80);
      sTitle('Photos d\'intervention');
      // Aucun intitule automatique sous les photos : seul le commentaire saisi
      // par l'utilisateur est imprime, et uniquement s'il en a ecrit un.
      const allPhotos = photos.map((p, i) => ({ src: p, comment: (photoComments[i] || '').trim() })).filter(p => p.src);
      const imgW = (CW - 6) / 2;
      for (let i = 0; i < allPhotos.length; i += 2) {
        const ligne = allPhotos.slice(i, i + 2);
        // Hauteur de la rangee calee sur le FORMAT REEL des photos : une rangee de
        // photos portrait est plus haute, une rangee paysage plus basse. Les deux
        // colonnes gardent la meme hauteur, et aucune image n'est etiree.
        const imgH = (typeof _pdfRangeeH === 'function')
          ? _pdfRangeeH(doc, ligne.map(ph => ph.src), imgW, 45, 88)
          : 55;
        let capH = 0;
        const caps = ligne.map(ph => {
          if (!ph.comment) return [];
          const l = doc.splitTextToSize(String(ph.comment), imgW - 4).slice(0, 2);
          capH = Math.max(capH, l.length * 3.8 + 1.5);
          return l;
        });
        checkPage(imgH + capH + 9);
        ligne.forEach((ph, k) => {
          const x = M + k * (imgW + 6);
          try {
            const fmt = String(ph.src).startsWith('data:image/png') ? 'PNG' : 'JPEG';
            if (typeof _pdfImgFit === 'function') {
              _pdfImgFit(doc, ph.src, fmt, x, y, imgW, imgH, { bord: C.border });
            } else {
              doc.addImage(ph.src, fmt, x, y, imgW, imgH);
              doc.setDrawColor(...C.border);
              doc.rect(x, y, imgW, imgH, 'S');
            }
            if (caps[k].length) {
              doc.setFont(_rapFont(), 'normal');
              doc.setFontSize(7.5);
              doc.setTextColor(...C.text);
              doc.text(caps[k], x + 2, y + imgH + 4.2);
            }
          } catch (e) { console.warn('Image error:', e); }
        });
        y += imgH + capH + 7;
      }
    }

    // ── RÉSULTAT & RECOMMANDATIONS ────────────────────────────
    // RDV + Garantie + Montant + Durée selon coches
    const showPrix = rapport.showPrix !== false;
    const showDuree = rapport.showDuree !== false;
    const showRdv = rapport.showRdv !== false;
    const showGarantie = rapport.showGarantie !== false;
    const showGarantieNote = rapport.showGarantieNote !== false;

    const boxes = [];
    if (showPrix && rapport.montant) boxes.push([rapport.montant + ' CHF', 'Montant', C.navy, C.white]);
    if (showRdv && rapport.rdv) {
      const rdvLabel = fmtDate(rapport.rdv) + (rapport.rdvHeure ? ' à ' + rapport.rdvHeure : '');
      boxes.push([rdvLabel, 'Prochain RDV', [240,243,248], C.navy]);
    }
    if (showGarantie && rapport.garantie) boxes.push([rapport.garantie, 'Garantie', [240,243,248], C.navy]);
    if (showDuree && rapport.duree) boxes.push([rapport.duree + ' h', 'Durée', [240,243,248], C.navy]);

    // Rien à mettre dedans : on n'imprime même pas le bandeau.
    const _aResultat = !_pdfVide(rapport.resultat) || !_pdfVide(rapport.recommandations) || boxes.length;
    if (_aResultat) { sTitle('Résultat & Recommandations'); checkPage(30); }
    if (!_pdfVide(rapport.resultat)) {
      doc.setFillColor(232, 247, 240);
      doc.roundedRect(M, y, CW, 10, 2, 2, 'F');
      doc.setDrawColor(110, 231, 183);
      doc.roundedRect(M, y, CW, 10, 2, 2, 'S');
      doc.setFont(_rapFont(), 'bold');
      doc.setFontSize(9);
      doc.setTextColor(6, 95, 70);
      doc.text('Résultat :', M + 3, y + 6.5);
      doc.setFont(_rapFont(), 'normal');
      doc.text(rapport.resultat, M + 30, y + 6.5);
      y += 14;
    }
    if (!_pdfVide(rapport.recommandations)) {
      checkPage(22);
      // Libellé + bandeau de couleur distincte pour la conclusion
      doc.setFont(_rapFont(), 'bold'); doc.setFontSize(9); doc.setTextColor(67, 56, 202);
      doc.text('RECOMMANDATION / CONCLUSION', M + 1, y + 4);
      y += 7;
      textBox(rapport.recommandations, [237, 240, 253]);   // fond bleu-lavande
    }

    if (boxes.length) {
      checkPage(25);
      const boxW = (CW - (boxes.length-1)*4) / boxes.length;
      boxes.forEach(([val, lbl, bg, tc], i) => {
        const bx = M + i*(boxW + 4);
        doc.setFillColor(...bg);
        doc.roundedRect(bx, y, boxW, 16, 2, 2, 'F');
        doc.setTextColor(...tc);
        doc.setFont(_rapFont(), 'bold');
        doc.setFontSize(7);
        doc.text(lbl.toUpperCase(), bx + 3, y + 5.5);
        doc.setFontSize(11);
        doc.text(String(val), bx + 3, y + 13);
      });
      y += 21;
    }
    if (showGarantieNote && rapport.garantieNote) { textBox(rapport.garantieNote); y += 3; }

    // ── SIGNATURE (uniquement locataire) ─────────────────────
    const showSigClient = rapport.showSigClient !== false;
    if (showSigClient) {
      checkPage(52);
      sTitle('Signature');
      y += 3;
      const sigW = (CW - 10) / 2; // même largeur qu'avant (demi-page)
      const bx = M;
      doc.setFillColor(249, 250, 251);
      doc.roundedRect(bx, y, sigW, 38, 2, 2, 'F');
      doc.setDrawColor(...C.border);
      doc.roundedRect(bx, y, sigW, 38, 2, 2, 'S');
      doc.setFont(_rapFont(), 'bold'); doc.setFontSize(7.5); doc.setTextColor(...C.navy);
      doc.text('LOCATAIRE', bx + 3, y + 6);
      doc.setFont(_rapFont(), 'normal'); doc.setFontSize(8); doc.setTextColor(...C.text);
      doc.text(rapport.locataire || '—', bx + 3, y + 13);
      doc.setFillColor(255,255,255);
      doc.rect(bx + 3, y + 16, sigW - 6, 14, 'F');
      if (rapport.sigLocataire && rapport.sigLocataire.length > 100 && rapport.sigLocataire !== 'data:,') {
        try { doc.addImage(rapport.sigLocataire, 'PNG', bx + 3, y + 16, sigW - 6, 14); } catch(e) {}
      }
      doc.setDrawColor(...C.border);
      doc.line(bx + 3, y + 31, bx + sigW - 3, y + 31);
      doc.setFontSize(7); doc.setTextColor(...C.muted);
      doc.text('Signature', bx + 3, y + 36);
      doc.text(fmtDate(rapport.date), bx + sigW - 3, y + 36, { align: 'right' });
      y += 44;
    }

    // ── FOOTER : retiré sur demande (aucun bas de page sur le rapport) ──

    return doc;
  } catch(e) {
    console.error('PDF generation error:', e);
    return null;
  }
}

// ── BOUTON IMPRIMER ──────────────────────────────────────────
function printRapport() {
  downloadOrPrintPDF(true);
}

// ── TÉLÉCHARGER PDF ──────────────────────────────────────────
function downloadPDF() {
  downloadOrPrintPDF(false);
}

async function downloadOrPrintPDF(print = false) {
  toast('Génération PDF...', '#1a2744');
  const r = getCurrentRapportData();
  // Charger photos (async)
  if (state.photos && state.photos.some(p=>p)) {
    r.photos = state.photos;
  } else {
    try { r.photos = await DB.loadPhotos(r.id); } catch { r.photos = []; }
  }
  const doc = generatePDF(r);
  if (doc) {
    if (print) {
      doc.autoPrint();
      doc.output('dataurlnewwindow');
    } else {
      doc.save(`DERATEK-${r.id || 'rapport'}-${r.date || ''}.pdf`);
      toast('PDF téléchargé ✓', '#2d9e6b');
    }
  } else {
    toast('Erreur génération PDF', '#e63946');
  }
}

// ── DONNÉES RAPPORT ACTUEL ───────────────────────────────────
function getCurrentRapportData() {
  const nuisibles = [];
  document.querySelectorAll('#tab-nuisibles input[type=checkbox]:checked').forEach(c => nuisibles.push(c.value));
  const traitement = [];
  ['t-pulv','t-vapeur','t-thermique','t-injection','t-appats','t-monitoring','t-desinfect','t-flocage','t-gel','t-poudre','t-fumigation','t-pose','t-appatage','t-rodenticide','t-racumin','t-talonwax','t-gel-fl','t-gel-fe','t-gel-ff','t-gel-fp','t-gel-bg','t-gel-ba','t-gel-bo','t-gel-br','t-rep-rong','t-rep-fouine','t-solentra','t-talon'].forEach(id => {
    const el = document.getElementById(id); if (el && el.checked) traitement.push(id);
  });
  const clientId = document.getElementById('r-client').value;
  const client = DB.clients.find(c => c.id === clientId);
  return {
    id:           document.getElementById('r-id').value,
    clientNom:    client ? client.nom : '',
    clientAdresse: client ? ((client.adresse||'') + (client.npa?' '+client.npa:'') + (client.ville?' '+client.ville:'')).trim() : '',
    clientEmail:  document.getElementById('r-email').value,
    date:         document.getElementById('r-date').value,
    tech:         document.getElementById('r-tech').value,
    contact:      document.getElementById('r-contact').value,
    contactRole:  document.getElementById('r-contact-role') ? document.getElementById('r-contact-role').value : '',
    tel:          document.getElementById('r-tel').value,
    email:        document.getElementById('r-email').value,
    adresse:      document.getElementById('r-adresse').value,
    npa:          document.getElementById('r-npa').value,
    ville:        document.getElementById('r-ville').value,
    localisation: document.getElementById('r-localisation').value,
    batiment:     document.getElementById('r-batiment').value,
    noint:        document.getElementById('r-noint').value,
    bonCommande:  document.getElementById('r-bon-commande') ? document.getElementById('r-bon-commande').value : '',
    locataire:    document.getElementById('r-locataire') ? document.getElementById('r-locataire').value : '',
    locataireTel: document.getElementById('r-locataire-tel') ? document.getElementById('r-locataire-tel').value : '',
    locataireEmail: document.getElementById('r-locataire-email') ? document.getElementById('r-locataire-email').value : '',
    locataireAdresse: document.getElementById('r-locataire-adresse') ? document.getElementById('r-locataire-adresse').value : '',
    showPrix:     document.getElementById('r-show-prix') ? document.getElementById('r-show-prix').checked : true,
    showDuree:    document.getElementById('r-show-duree') ? document.getElementById('r-show-duree').checked : true,
    showRdv:      document.getElementById('r-show-rdv') ? document.getElementById('r-show-rdv').checked : true,
    showGarantie: document.getElementById('r-show-garantie') ? document.getElementById('r-show-garantie').checked : true,
    showGarantieNote: document.getElementById('r-show-garantie-note') ? document.getElementById('r-show-garantie-note').checked : true,
    showPrecautions: document.getElementById('r-show-precautions') ? document.getElementById('r-show-precautions').checked : true,
    volume:       document.getElementById('r-volume') ? document.getElementById('r-volume').value : '',
    photoComments: [0,1,2,3,4,5].map(i => { const el = document.getElementById('r-photo-comment-'+i); return el ? el.value : ''; }),
    materiels:    state.materiels || [],
    materielComment: document.getElementById('r-materiel-comment') ? document.getElementById('r-materiel-comment').value : '',
    garantieNote: document.getElementById('r-garantie-note') ? document.getElementById('r-garantie-note').value : '',
    showSigClient: document.getElementById('r-show-sig-client') ? document.getElementById('r-show-sig-client').checked : true,
    sigLocataire: document.getElementById('sig-locataire') ? document.getElementById('sig-locataire').toDataURL() : '',
    nuisibles, description: document.getElementById('r-description').value,
    nbPassages:   document.getElementById('r-nb-passages') ? document.getElementById('r-nb-passages').value : '',
    datesInterv:  (typeof rReadDates === 'function') ? rReadDates() : [],
    niveau:       document.getElementById('r-niveau').value,
    superficie:   document.getElementById('r-superficie').value,
    pieces:       document.getElementById('r-pieces').value,
    zones:        document.getElementById('r-zones').value,
    origine:      document.getElementById('r-origine').value,
    contraintes:  document.getElementById('r-contraintes').value,
    traitement,
    produits:     state.produits,
    precautions:  document.getElementById('r-precautions').value,
    duree:        document.getElementById('r-duree').value,
    montant:      document.getElementById('r-montant').value,
    resultat:     document.getElementById('r-resultat').value,
    recommandations: document.getElementById('r-recommandations').value,
    rdv:          document.getElementById('r-rdv').value,
    rdvHeure:     document.getElementById('r-rdv-heure') ? document.getElementById('r-rdv-heure').value : '',
    garantie:     document.getElementById('r-garantie').value,
    photos:       state.photos || [],
  };
}
