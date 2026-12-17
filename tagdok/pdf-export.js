/* TagDok · offline A4 reports. Keep tag codes and measurements as selectable text. */
(() => {
  'use strict';
  const columns = ['Skapnr.', 'Tag-nr.', 'Nippeltilstand', 'Mangler tagskilt', 'Andre feil', 'Plassering', 'Kommentarer'];
  const references = row => [
    ...(row.cabDocs || []).map(a => ['Skap', a]),
    ...(row.tagDocs || []).map(a => ['Tag', a])
  ];
  const heading = row => row.bad ? 'Avvik' : row.unknown ? 'Ufullstendig kontroll' : 'Ingen registrerte avvik';

  // Browser decoding respects orientation and converts PNG, JPEG and WebP to a bounded image.
  async function photo(doc, file, width) {
    const src = URL.createObjectURL(file.blob);
    try {
      const image = new Image();
      image.src = src;
      await image.decode();
      const scale = Math.min(1, width * 3 / image.naturalWidth, 1200 / image.naturalHeight);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.87));
      return await doc.embedJpg(await blob.arrayBuffer());
    } catch {
      throw Error('Kan ikke ta med bildet «' + file.name + '». Kontroller filen eller fjern avmerkingen for bilder.');
    } finally {
      URL.revokeObjectURL(src);
    }
  }

  async function write({project, rows, compact = false, pictures = true, drawings = true}) {
    if (!rows.length) throw Error('Velg minst én rad.');
    const {PDFDocument, PageSizes, StandardFonts, rgb} = window.PDFLib;
    const doc = await PDFDocument.create();
    const regular = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const [W, H] = compact ? [...PageSizes.A4].reverse() : PageSizes.A4;
    const margin = 32, right = W - margin, width = W - 2 * margin, bottom = H - 53;
    const ink = rgb(0.066,0.16,0.25), teal = rgb(0.027,0.41,0.37), muted = rgb(0.31,0.39,0.47);
    const pale = rgb(0.94,0.96,0.97), line = rgb(0.8,0.84,0.88), white = rgb(1,1,1), red = rgb(0.69,0.21,0.1);
    const title = compact ? 'Tagregister' : rows.every(r => r.bad) ? 'Avviksrapport' : 'Kontrollrapport';
    const name = project.name || project.filename || 'TagDok';
    const date = new Intl.DateTimeFormat('nb-NO', {dateStyle:'medium'}).format(new Date());
    doc.setTitle(title + ' · ' + name);
    doc.setCreator('TagDok');
    doc.setProducer('TagDok');
    let page, y, nextPage;

    // WinAnsi covers Scandinavian text. Render other symbols as small glyph images.
    const charset = new Set(regular.getCharacterSet());
    const supported = sym => charset.has(sym.codePointAt(0));
    const glyphs = new Map();
    const glyph = sym => {
      if (glyphs.has(sym)) return glyphs.get(sym);
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      ctx.font = '60px sans-serif';
      canvas.width = Math.ceil(ctx.measureText(sym).width) + 8;
      canvas.height = 82;
      ctx.font = '60px sans-serif';
      ctx.fillStyle = '#112940';
      ctx.fillText(sym,4,63);
      const item = {canvas, placements:[]};
      glyphs.set(sym,item);
      return item;
    };
    const charWidth = (sym, font, size) => supported(sym)
      ? font.widthOfTextAtSize(sym, size) : glyph(sym).canvas.width * size / 60;
    const clean = value => String(value ?? '').normalize('NFC').replace(/\r\n?/g,'\n')
      .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g,' ');
    function wrap(value, limit, size, font = regular) {
      const result = [];
      for (const para of clean(value).split('\n')) {
        let current = '', used = 0;
        for (const word of para.split(/( +)/)) {
          if (!word) continue;
          const lengths = Array.from(word, ch => charWidth(ch, font, size));
          const wordWidth = lengths.reduce((a,b) => a+b, 0);
          if (current && used+wordWidth > limit) {
            result.push(current.trimEnd());
            current = ''; used = 0;
            if (!word.trim()) continue;
          }
          if (wordWidth <= limit) {current += word; used += wordWidth; continue}
          let i = 0;
          for (const ch of word) {
            const advance = lengths[i++];
            if (current && used+advance > limit) {result.push(current); current = ''; used = 0}
            current += ch; used += advance;
          }
        }
        result.push(current.trimEnd());
      }
      return result;
    }
    function label(value, x, top, size, font = regular, color = ink) {
      let start = x, run = '';
      const flush = () => {
        if (run) page.drawText(run,{x:start, y:H-top-size, size, font, color});
        run = '';
      };
      for (const sym of value) {
        if (supported(sym)) run += sym;
        else {
          flush();
          glyph(sym).placements.push({page,x,y:H-top-size*79/60,size});
        }
        x += charWidth(sym,font,size);
        if (!run) start = x;
      }
      flush();
    }
    function short(value, x, top, limit, size, font, color) {
      const lines = wrap(clean(value).replace(/\n/g,' '), limit-size, size, font);
      label(lines[0]+(lines.length>1?'…':''),x,top,size,font,color);
    }
    function box(x,top,w,h,color) {
      page.drawRectangle({x,y:H-top-h,width:w,height:h,color});
    }
    function start(subtitle) {
      page = doc.addPage([W,H]);
      box(margin,27,width,3,teal);
      label('TagDok',margin,39,16,bold);
      label(title.toLocaleUpperCase('nb'),margin+81,44,10,bold,teal);
      label(date,right-regular.widthOfTextAtSize(date,10),44,10,regular,muted);
      short(name,margin,66,width,14,bold);
      short(subtitle,margin,88,width,9,regular,muted);
      y = 110;
    }
    const ensure = h => { if (y + h > bottom) nextPage() };

    // A logical row can continue on further pages, even for unbroken codes or long notes.
    function band(cells, size, leading, fill, padding, font = regular, color = ink) {
      const values = cells.map(c => wrap(c.value || '–', c.width-2*padding-1, size, c.font || font));
      const total = Math.max(...values.map(lines => lines.length));
      const capacity = () => Math.floor((bottom-y-padding*2) / leading);
      if (total > capacity() && y > 175) nextPage();
      let offset = 0;
      while (offset < total) {
        if (capacity() < 1) nextPage();
        const count = Math.min(total-offset,capacity());
        const height = count*leading+2*padding;
        if (fill) box(margin,y,width,height,fill);
        let x = margin;
        cells.forEach((cell,i) => {
          if (i && fill !== ink) box(x,y,0.5,height,line);
          values[i].slice(offset,offset+count).forEach((str,n) => {
            label(str,x+padding,y+padding+leading*n,size,cell.font || font,cell.color || color);
          });
          x += cell.width;
        });
        y += height;
        box(margin,y,width,0.55,line);
        offset += count;
      }
    }

    if (compact) {
      const hasRefs = drawings && rows.some(row => references(row).length);
      const widths = hasRefs ? [5,10,11,11,10,10,12,18,13] : [5,11,12,12,11,11,14,24];
      const cells = values => values.map((value,i) => ({value,width:width*widths[i]/100}));
      const headers = cells(['Rad', ...columns, ...(hasRefs?['Tegningsnr.']:[])]);
      const summary = rows.length + (rows.length===1?' rad':' rader')+'   /   '+rows.filter(r=>r.bad).length+' med avvik';
      nextPage = () => {
        start(summary);
        band(headers,8.5,10.5,ink,5,bold,white);
      };
      nextPage();
      for (const [i,row] of rows.entries()) {
        const values = [String(row.row),...row.fields];
        if (hasRefs) values.push(references(row).map(([type,a]) => type+' · '+(a.num||a.name)).join('\n'));
        const data = cells(values);
        data[2].font = bold;
        if (row.bad) {
          data[2].value = (data[2].value || '–')+'\nAvvik';
          data[2].color = red;
        }
        band(data,8.5,11.5,i%2?pale:null,5);
        if (i%100===99) await new Promise(resolve=>setTimeout(resolve,0));
      }
    } else {
      for (const [i,row] of rows.entries()) {
        const [cab,tag] = row.fields;
        const ref = 'Post '+(i+1)+' av '+rows.length+'    /    Rad '+row.row;
        nextPage = () => start(ref+'    /    '+(tag||'–')+'    /    '+(cab||'–')+'    /    Fortsettelse');
        start(ref);
        const statusColor = row.bad ? red : row.unknown ? muted : teal;
        const status = heading(row);
        label(status,right-bold.widthOfTextAtSize(status,10),87,10,bold,statusColor);
        const group = (labels,entries,widths,size,fill) => {
          const cells = list => list.map((value,index) => ({value,width:width*widths[index]}));
          ensure(52);
          band(cells(labels),9,11,fill,7,bold,muted);
          band(cells(entries),size,size+3,fill,7,bold);
          y += 12;
        };
        const fact = (key,value) => band([
          {value:key, width:110,font:bold,color:muted},
          {value, width:width-110}
        ],10.5,14,null,8);
        group([columns[1],columns[0]],[tag,cab],[0.58,0.42],17,pale);
        fact(columns[5],row.fields[5]);
        y += 12;
        group(columns.slice(2,5),row.fields.slice(2,5),[0.32,0.34,0.34],11,pale);
        fact(columns[6],row.fields[6]);
        if (drawings) {
          for (const [type,a] of references(row)) {
            fact(type+'tegning',[a.num, a.caption, a.name].filter(Boolean).join(' · '));
          }
        }
        const photos = pictures ? row.photos || [] : [];
        for (let k=0; k<photos.length; k+=2) {
          const pair = photos.slice(k,k+2);
          const col = width/pair.length;
          const frames = [];
          for (const file of pair) {
            const image = await photo(doc,file,col-12);
            const dims = image.scaleToFit(col-12,235);
            frames.push({image,...dims});
          }
          const height = Math.max(...frames.map(f=>f.height))+12;
          ensure(height+42);
          y += 12;
          frames.forEach((frame,n) => {
            const x = margin+col*n;
            box(x,y,col,height,pale);
            page.drawImage(frame.image,{
              x:x+(col-frame.width)/2, y:H-y-(height+frame.height)/2,
              width:frame.width,height:frame.height
            });
          });
          y += height;
          band(pair.map((a,n)=>({value:a.caption || a.name || 'Bilde '+(k+n+1),width:col})),9,12,pale,6);
        }
        if (i%25===24) await new Promise(resolve=>setTimeout(resolve,0));
      }
    }

    const pages = doc.getPages();
    const source = [project.filename,project.sheet].filter(Boolean).join(' · ') || name;
    pages.forEach((p,index) => {
      page = p;
      box(margin,H-40,width,0.8,line);
      short(source,margin,H-32,width-135,8.5,regular,muted);
      const folio = 'Side '+(index+1)+' av '+pages.length;
      label(folio,right-bold.widthOfTextAtSize(folio,8.5),H-32,8.5,bold,muted);
    });
    for (const {canvas,placements} of glyphs.values()) {
      const bitmap = await doc.embedPng(canvas.toDataURL('image/png'));
      for (const {page,x,y,size} of placements) {
        page.drawImage(bitmap,{x,y,width:canvas.width*size/60,height:canvas.height*size/60});
      }
    }
    return new Blob([await doc.save()],{type:'application/pdf'});
  }
  window.TagPDF = {write};
})();
