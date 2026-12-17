/* TagDok – read only the selected OOXML worksheet. No macros, formula evaluation or remote links. */
(() => {
  'use strict';
  const titles = ['Skapnr.', 'Tag-nr.', 'Nippeltilstand', 'Mangler tagskilt', 'Andre feil', 'Plassering', 'Kommentarer'];
  const letters = 'ABCDEFG';
  const mib = 1024 * 1024, maxFile = 48 * mib, maxPart = 32 * mib, maxRows = 75000;
  const xmlReader = new DOMParser();
  const empty = () => Array(7).fill('');
  const present = value => /\S/.test(value);
  const child = (node, tag) => {
    if (node) for (const el of node.children) if (el.localName === tag) return el;
    return null;
  };
  class UserError extends Error {}
  function fail(message) { throw new UserError(message); }
  function tooMany() { fail('Filen inneholder mer enn 75 000 datarader. Del opp listen og importer på nytt.'); }
  function decode(bytes, csv = false) {
    const le = bytes[0] === 255 && bytes[1] === 254;
    const be = bytes[0] === 254 && bytes[1] === 255;
    try {
      return new TextDecoder(le ? 'utf-16le' : be ? 'utf-16be' : 'utf-8', {fatal:true}).decode(bytes);
    } catch {
      if (csv && !le && !be) return new TextDecoder('windows-1252').decode(bytes);
      fail('Kan ikke lese tegnsettet. Lagre en ny kopi i Excel eller som CSV i UTF-8.');
    }
  }

  // Bound the actual inflated size as well as the size declared by the archive.
  async function xmlPart(zip, name, rootName, limit = maxPart) {
    const entry = zip.file(name);
    if (!entry || entry.dir) fail('Mangler en nødvendig del av arbeidsboken. Lagre en ny kopi som .xlsx.');
    const tooLarge = 'En del av arbeidsboken er for stor. Kopier kolonne A–G til en mindre arbeidsbok.';
    if (entry._data?.uncompressedSize > limit) fail(tooLarge);
    const bytes = await new Promise((resolve,reject) => {
      const chunks = [];
      let size = 0, stopped = false;
      const stream = entry.internalStream('uint8array');
      stream.on('data', b => {
        if (stopped) return;
        size += b.byteLength;
        if (size > limit) {
          stopped = true;
          stream.pause();
          reject(new UserError(tooLarge));
        } else chunks.push(b);
      }).on('error',reject).on('end',() => {
        if (stopped) return;
        const data = new Uint8Array(size);
        let pos = 0;
        for (const chunk of chunks) { data.set(chunk,pos); pos += chunk.byteLength; }
        resolve(data);
      }).resume();
    });
    const source = decode(bytes);
    if (/<!DOCTYPE|<!ENTITY/i.test(source)) fail('Arbeidsboken inneholder XML-deklarasjoner som ikke støttes.');
    const root = xmlReader.parseFromString(source,'application/xml').documentElement;
    if (root?.localName !== rootName || root.getElementsByTagNameNS('*','parsererror').length) {
      fail('Ugyldig Excel-innhold. Åpne arbeidsboken i Excel og lagre den på nytt.');
    }
    return root;
  }

  function partPath(base, target) {
    if (!target || /[?#]|^[a-z]+:|^\/\//i.test(target)) fail('Ugyldig filreferanse i Excel-arket.');
    const parts = target.startsWith('/') ? [] : base.split('/').slice(0,-1);
    for (const value of target.replaceAll('\\','/').split('/')) {
      if (!value || value === '.') continue;
      if (value === '..') {
        if (!parts.length) fail('Ugyldig filsti i arbeidsboken.');
        parts.pop();
      } else parts.push(value);
    }
    return parts.join('/');
  }
  function relationships(root, base) {
    const rel = new Map();
    for (const el of root.children) {
      if (el.localName !== 'Relationship' || el.getAttribute('TargetMode')?.toLowerCase() === 'external') continue;
      const type = el.getAttribute('Type')?.split('/').pop();
      if (!['officeDocument','sharedStrings','worksheet','styles'].includes(type)) continue;
      const path = partPath(base,el.getAttribute('Target'));
      rel.set(el.getAttribute('Id'),{type,path});
    }
    return rel;
  }
  const unquote = text => text.replace(/_x([\da-f]{4})_/gi, (_,code)=>String.fromCharCode(parseInt(code,16)));
  function rich(el) {
    let val = '';
    if (el) for (const node of el.children) {
      if (node.localName === 't') val += node.textContent;
      else if (node.localName === 'r') val += child(node,'t')?.textContent || '';
    }
    return unquote(val);
  }
  // Excel stores 00123 as 123 with a number format. Handle integer ID masks, including literal prefixes.
  function parseFormat(code) {
    if (!code) return null;
    const pattern = code.split(';',1)[0].replace(/\[[a-z]+\]/gi,'');
    if (pattern === 'General' || pattern === '@' || pattern === '0') return null;
    const tokens = pattern.match(/"[^"]*"|\\.|./g) || [];
    if (tokens.length > 256 || !tokens.includes('0') || tokens.some(t => !/^("[^"]*"|\\.|[0# ()+-])$/.test(t))) return false;
    return raw => {
      if (!/^\d+(?:\.0+)?$/.test(raw)) return raw;
      const digits = raw.split('.')[0];
      let pos = digits.length, slots = tokens.filter(t=>t==='0'||t==='#').length, out = '';
      for (let i=tokens.length-1; i>=0; i--) {
        const t = tokens[i];
        if (t === '0' || t === '#') {
          out = (pos>0 ? digits[--pos] : t==='0'?'0':'') + out;
          if (--slots===0 && pos>0) out = digits.slice(0,pos) + out;
        } else out = (t.startsWith('"') ? t.slice(1,-1) : t.startsWith('\\') ? t.slice(1) : t) + out;
      }
      return out;
    };
  }
  function formats(styles) {
    const custom = new Map();
    for (const item of child(styles,'numFmts')?.children || []) {
      if (item.localName === 'numFmt') custom.set(item.getAttribute('numFmtId'),parseFormat(item.getAttribute('formatCode')));
    }
    const list = [];
    for (const xf of child(styles,'cellXfs')?.children || []) {
      if (xf.localName !== 'xf') continue;
      const id = xf.getAttribute('numFmtId') || '0';
      list.push(custom.has(id) ? custom.get(id) : ['0','1','49'].includes(id) ? null : false);
    }
    return list;
  }
  function valueOf(cell, strings, masks, meta) {
    const type = cell.getAttribute('t') || 'n';
    if (type === 'inlineStr') return rich(child(cell,'is'));
    const raw = child(cell,'v')?.textContent;
    if (raw == null || raw === '') {
      if (child(cell,'f') && !(type === 'str' && raw === '')) meta.uncached++;
      return '';
    }
    if (type==='s') {
      const number = Number(raw);
      if (!Number.isSafeInteger(number) || number < 0 || number >= strings.length) {
        fail('En celle har en ugyldig tekstreferanse. Lagre filen på nytt i Excel.');
      }
      return strings[number];
    }
    if (type==='str') return unquote(raw);
    if (type==='b') return raw === '1' || /^true$/i.test(raw) ? 'Ja' : 'Nei';
    if (type==='e') meta.errors++;
    if (type==='n') {
      const mask = masks[Number(cell.getAttribute('s') || 0)];
      if (mask) return mask(raw);
      if (mask === false) meta.numeric++;
    }
    return raw;
  }

  // Record maps preserve original row numbers even across omitted blank rows.
  function finish(records, meta) {
    const first = records.get(1) || empty(), second = records.get(2) || empty();
    const normal = t => t.toLowerCase().replace(/[^a-zæøå0-9]/g,'');
    const header = r => /^(ska[pb](s|r)?(nr|nummer|id|no)?|cabinet(number|no|id|nr)?)$/.test(normal(r[0])) &&
      /^(tagg?(nummer|nr|no|id|number)?|instrumenttag)$/.test(normal(r[1]));
    const headerRow = header(first) && !header(second) ? 1 : 2;
    const headers = headerRow===1 ? first : second;
    const warnings = [];
    if (headerRow===1) warnings.push('Kolonneoverskriftene ble funnet i rad 1. Første datarad er rad 2.');
    if (!header(headers)) warnings.push('Kontroller kolonnene. A er tolket som skapnummer og B som tagnummer.');
    if (headers.slice(2).some(t=>!present(t))) warnings.push('En eller flere overskrifter i C–G mangler. Verdiene er lest etter kolonneplassering.');
    if (meta.extra) warnings.push('Kolonner etter G er utelatt.');
    if (meta.uncached) warnings.push('Formler uten lagret resultat ('+meta.uncached+') gir tomme felt. Beregn og lagre i Excel før import.');
    if (meta.errors) warnings.push('Celler med Excel-feil ('+meta.errors+') er beholdt med feilmelding i listen.');
    if (meta.numeric) warnings.push('Noen tall er lest uten formatering. Kontroller blant annet datoer og nummer.');
    const rows = [];
    let noTag=0,noCab=0;
    for (const [row,fields] of records) {
      if (row<=headerRow || !fields.some(present)) continue;
      if (!present(fields[0])) noCab++;
      if (!present(fields[1])) noTag++;
      rows.push({row,fields});
      if (rows.length>maxRows) tooMany();
    }
    rows.sort((a,b)=>a.row-b.row);
    if(noTag) warnings.push(noTag+(noTag===1?' rad':' rader')+' uten tagnummer.');
    if(noCab) warnings.push(noCab+(noCab===1?' rad':' rader')+' uten skapnummer.');
    if(!rows.length) warnings.push('Ingen data i kolonne A–G under overskriftene.');
    return {headers,headerRow,rows,warnings};
  }
  const stats=()=>({extra:false,uncached:0,errors:0,numeric:0});
  function sheetRecords(root, strings, masks) {
    const data = child(root,'sheetData');
    if (!data) fail('Arket mangler en lesbar celletabell.');
    const records = new Map(),meta=stats();
    let row = 0;
    for (const line of data.children) {
      if (line.localName!=='row') continue;
      row = Number(line.getAttribute('r') || row+1);
      if(!Number.isInteger(row) || row<1 || row>1048576 || records.has(row)) fail('Ugyldig eller duplisert radnummer i arket.');
      const fields=empty();
      let col=-1;
      for (const cell of line.children) {
        if (cell.localName!=='c') continue;
        const ref=cell.getAttribute('r');
        if (!ref) col++;
        else {
          const m=/^([a-z]{1,3})(\d+)$/i.exec(ref);
          if (!m || +m[2]!==row) fail('Ugyldig cellereferanse i rad '+row+'.');
          col=m[1].length === 1 ? m[1].toUpperCase().charCodeAt(0)-65 : 26;
        }
        if (col>=7) {
          if (child(cell,'v')?.textContent || child(cell,'is')?.textContent || child(cell,'f')) meta.extra=true;
          continue;
        }
        fields[col]=valueOf(cell,strings,masks,meta);
      }
      if (row<=2 || fields.some(present)) records.set(row,fields);
      if (records.size > maxRows+2) tooMany();
    }
    const merged=[];
    for (const merge of child(root,'mergeCells')?.children || []) {
      const coords=/^A(\d+):A(\d+)$/i.exec(merge.getAttribute('ref')||'');
      if (coords && +coords[1]>=2 && +coords[2]>+coords[1]) merged.push([+coords[1],+coords[2]]);
    }
    if (merged.length) {
      merged.sort((a,b)=>a[0]-b[0]);
      let i=0;
      for (const row of [...records.keys()].sort((a,b)=>a-b)) {
        while(i<merged.length && merged[i][1]<row) i++;
        if(i===merged.length) break;
        const start=merged[i][0],fields=records.get(row);
        if(start<row && !present(fields[0])) fields[0]=records.get(start)?.[0] || '';
      }
    }
    return finish(records,meta);
  }

  async function xlsx(bytes) {
    const zip = await JSZip.loadAsync(bytes,{createFolders:false});
    if(Object.keys(zip.files).length>20000) fail('For mange filer i denne arbeidsboken. Lagre en kopi med kun taglisten.');
    let book='xl/workbook.xml';
    if(!zip.file(book)) {
      const rel=relationships(await xmlPart(zip,'_rels/.rels','Relationships',mib),'');
      book=[...rel.values()].find(r=>r.type==='officeDocument')?.path || book;
    }
    const bookRoot=await xmlPart(zip,book,'workbook',4*mib);
    const slash=book.lastIndexOf('/')+1, base=book.slice(0,slash);
    const rels=relationships(await xmlPart(zip,base+'_rels/'+book.slice(slash)+'.rels','Relationships',4*mib),book);
    const files=[...rels.values()];
    const sheets=[];
    for (const sheet of child(bookRoot,'sheets')?.children || []) {
      if (sheet.localName!=='sheet') continue;
      const id=sheet.getAttribute('r:id') || Array.from(sheet.attributes).find(a=>a.localName==='id')?.value;
      const rel=rels.get(id);
      if (rel?.type!=='worksheet') continue;
      sheets.push({name:sheet.getAttribute('name') || 'Ark '+(sheets.length+1),path:rel.path});
    }
    if(!sheets.length) fail('Arbeidsboken inneholder ingen lesbare regneark.');
    const names = files.find(f=>f.type==='sharedStrings')?.path || base+'sharedStrings.xml';
    const stylePath=files.find(f=>f.type==='styles')?.path || base+'styles.xml';
    const strings=[];
    if (zip.file(names)) {
      const table=await xmlPart(zip,names,'sst');
      for (const node of table.children) if (node.localName==='si') strings.push(rich(node));
    }
    const masks=zip.file(stylePath)?formats(await xmlPart(zip,stylePath,'styleSheet',8*mib)):[];
    return {
      sheets:sheets.map(v=>v.name),
      async read(index=0) {
        if(!sheets[index]) fail('Velg et gyldig regneark.');
        try {
          return sheetRecords(await xmlPart(zip,sheets[index].path,'worksheet'),strings,masks);
        } catch (e) {
          if(e instanceof UserError) throw e;
          fail('Kunne ikke lese arket. Prøv et annet ark eller en ny kopi av filen.');
        }
      }
    };
  }

  function delimiter(text) {
    const scores=new Map([[';',0],['\t',0],[',',0]]);
    const counts=new Map([...scores.keys()].map(key=>[key,0]));
    let quoted=false,lines=0;
    for(let i=0;i<=text.length&&lines<30&&i<=262144;i++){
      const ch=text[i];
      if(ch==='"') {
        if(quoted&&text[i+1]==='"')i++;
        else quoted=!quoted;
      }else if(!quoted){
        if(scores.has(ch)) counts.set(ch,counts.get(ch)+1);
        if(ch==null||ch==='\n'||ch==='\r'){
          if(ch==='\r'&&text[i+1]==='\n')i++;
          for(const [key,n] of counts){
            scores.set(key,scores.get(key)+(n===6?16:Math.min(7,n)));
            counts.set(key,0);
          }
          lines++;
        }
      }
    }
    return [...scores].sort((a,b)=>b[1]-a[1])[0][0];
  }
  function csv(bytes,name) {
    if(bytes.byteLength>16*mib) fail('CSV-filen er for stor. Bruk en fil under 16 MB.');
    let text=decode(bytes,true);
    if(text.includes('\0')||/^\s*<(\?xml|html|!doctype|table)/i.test(text)) fail('Filen er ikke ren CSV. Lagre som .xlsx eller CSV i UTF-8.');
    const sep=/^sep=([,;\t])(?:\r\n|\r|\n)/i.exec(text);
    if(sep)text=text.slice(sep[0].length);
    const delim=sep?.[1] || (/\.tsv$/i.test(name)?'\t':delimiter(text));
    return {
      sheets:['Tagliste'],
      async read(index=0) {
        if(+index!==0)fail('Velg et gyldig ark.');
        const records=new Map(),meta=stats();
        let row=1,fields=empty(),col=0,quoted=false,closed=false,val='',multiple=false;
        for(let i=0;i<=text.length;i++){
          const c=text[i];
          if(quoted) {
            if(c==null)fail('En tekst i CSV-filen mangler avsluttende anførselstegn ved rad '+row+'.');
            if(c==='"'){
              if(text[i+1]==='"'){val+='"';i++}
              else {quoted=false;closed=true}
            }else val+=c;
          }else if(c===delim||c==='\r'||c==='\n'||c==null) {
            if(col<7)fields[col]=val;
            else if(present(val))meta.extra=true;
            val='';closed=false;
            if(c===delim){col++;multiple=true}
            else{
              if(c==='\r'&&text[i+1]==='\n')i++;
              if(row<=2||fields.some(present))records.set(row,fields);
              if(records.size>maxRows+2)tooMany();
              row++;col=0;fields=empty();
            }
          }else if(c==='"'&&!val&&!closed)quoted=true;
          else if(!closed)val+=c;
          else if(!/\s/.test(c))fail('Ugyldig CSV-format ved rad '+row+'. Kontroller skilletegn og anførselstegn.');
        }
        if(!multiple)fail('Fant ingen kolonner. Bruk semikolon, komma eller tabulator som skilletegn.');
        return finish(records,meta);
      }
    };
  }
  async function open(file) {
    if(!file?.size)fail('Filen er tom. Velg en Excel- eller CSV-fil.');
    if(file.size>maxFile)fail('Filen er større enn 48 MB. Lagre en kopi med færre rader og uten store vedlegg.');
    try {
      const bytes=new Uint8Array(await file.arrayBuffer());
      if(bytes[0]===0x50 && bytes[1]===0x4b)return await xlsx(bytes);
      if(/\.xls$/i.test(file.name))fail('Det gamle .xls-formatet støttes ikke. Lagre filen som .xlsx i Excel.');
      if(bytes[0]===0xd0 && bytes[1]===0xcf)fail('Filen bruker eldre Excel-format eller er passordbeskyttet. Bruk en ukryptert .xlsx-kopi.');
      if(/\.(csv|tsv)$/i.test(file.name)) return csv(bytes,file.name);
      fail('Ukjent filformat. Velg .xlsx, .xlsm, .csv eller .tsv.');
    } catch(e){
      if(e instanceof UserError)throw e;
      fail('Kunne ikke åpne arbeidsboken. Kontroller filen og lagre en ny .xlsx-kopi.');
    }
  }

  function escapeXML(s){
    return s.replace(/_x([a-f0-9]{4})_/gi,'_x005F_x$1_')
      .replace(/[\u0000-\u0008\u000b-\u000d\u000e-\u001f\ufffe\uffff]/g,c=>'_x'+c.charCodeAt(0).toString(16).padStart(4,'0')+'_')
      .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  }
  async function write(rows=[]) {
    if(!Array.isArray(rows))fail('Ugyldig radliste.');
    if(rows.length>maxRows)tooMany();
    const zip=new JSZip(),docNS='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const ssNS='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const packageNS='http://schemas.openxmlformats.org/package/2006/relationships';
    const types='application/vnd.openxmlformats-officedocument.spreadsheetml.';
    const part=(name,body)=>zip.file(name,'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+body);
    const rel=(id,type,path)=>'<Relationship Id="rId'+id+'" Type="'+docNS+'/'+type+'" Target="'+path+'"/>';
    part('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'+
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+
      '<Override PartName="/xl/workbook.xml" ContentType="'+types+'sheet.main+xml"/>'+
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="'+types+'worksheet+xml"/>'+
      '<Override PartName="/xl/styles.xml" ContentType="'+types+'styles+xml"/></Types>');
    part('_rels/.rels','<Relationships xmlns="'+packageNS+'">'+rel(1,'officeDocument','xl/workbook.xml')+'</Relationships>');
    part('xl/workbook.xml','<workbook xmlns="'+ssNS+'" xmlns:r="'+docNS+'"><sheets><sheet name="Tagregister" sheetId="1" r:id="rId1"/></sheets></workbook>');
    part('xl/_rels/workbook.xml.rels','<Relationships xmlns="'+packageNS+'">'+rel(1,'worksheet','worksheets/sheet1.xml')+rel(2,'styles','styles.xml')+'</Relationships>');
    const font=(size,color,bold)=>'<font>'+(bold?'<b/>':'')+'<sz val="'+size+'"/><color rgb="FF'+color+'"/><name val="Calibri"/></font>';
    const fill=color=>'<fill><patternFill patternType="solid"><fgColor rgb="FF'+color+'"/><bgColor indexed="64"/></patternFill></fill>';
    const xf=(f,fill,wrap)=>'<xf numFmtId="'+(wrap?49:0)+'" fontId="'+f+'" fillId="'+fill+'" borderId="0" xfId="0" applyFill="1" applyFont="1" applyNumberFormat="1" applyAlignment="1"><alignment vertical="center" wrapText="'+(wrap?1:0)+'"/></xf>';
    part('xl/styles.xml','<styleSheet xmlns="'+ssNS+'"><fonts count="3">'+font(11,'162D44',false)+font(15,'FFFFFF',true)+font(11,'FFFFFF',true)+'</fonts>'+
      '<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'+fill('10283F')+fill('185AA2')+fill('EDF4FA')+'</fills>'+
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'+
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'+
      '<cellXfs count="5">'+xf(0,0,false)+xf(1,2,false)+xf(2,3,false)+xf(0,0,true)+xf(0,4,true)+'</cellXfs>'+
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
    const widths=[19,22,21,22,35,30,52];
    const range='G'+(rows.length+2);
    function rowXML(n,values,style,height){
      return '<row r="'+n+'" ht="'+height+'" customHeight="1">'+values.map((value,i)=>{
        if(value.length>32767)fail('Teksten i '+letters[i]+n+' er for lang for Excel (maks. 32 767 tegn).');
        return '<c r="'+letters[i]+n+'" s="'+style+'" t="inlineStr"><is><t xml:space="preserve">'+escapeXML(value)+'</t></is></c>';
      }).join('')+'</row>';
    }
    const body=['<worksheet xmlns="'+ssNS+'"><dimension ref="A1:'+range+'"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'+
      widths.map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join('')+
      '</cols><sheetData>',rowXML(1,['TagDok  /  Tagregister'],1,30),rowXML(2,titles,2,24)];
    let length=0;
    for(let index=0;index<rows.length;index++){
      const src=rows[index]?.fields;
      if(!Array.isArray(src))fail('En rad mangler kolonner.');
      const values=Array.from(letters,(_,i)=>String(src[i]??''));
      const lines=Math.max(...values.map((v,i)=>v.split('\n').reduce((sum,p)=>sum+Math.max(1,Math.ceil(p.length/(widths[i]-2))),0)));
      const xml=rowXML(index+3,values,3+index%2,Math.min(400,6+16*lines));
      length+=xml.length;
      if(length>maxPart)fail('Utvalget er for stort. Eksporter færre rader om gangen.');
      body.push(xml);
    }
    body.push('</sheetData><autoFilter ref="A2:'+range+'"/><mergeCells count="1"><mergeCell ref="A1:G1"/></mergeCells></worksheet>');
    const data=body.join('');
    if(new TextEncoder().encode(data).length>maxPart)fail('Utvalget er for stort. Eksporter færre rader om gangen.');
    part('xl/worksheets/sheet1.xml',data);
    return zip.generateAsync({type:'blob',compression:'DEFLATE',compressionOptions:{level:4},mimeType:types+'sheet'});
  }
  window.TagExcel=Object.freeze({open,write});
})();
