// A UTF-8 JSON manifest describes the records and the raw image bytes that follow.
// Keeping images as Blob parts avoids base64 copies of every photo on the phone.
(() => {
  const signature = 'ANLOG01\n';
  const prefixSize = signature.length + 4;
  const invalidFile = 'Filen kunne ikke importeres. Vælg en komplet .anlaegslog-fil eksporteret fra appen.';
  const conflict = 'Filen indeholder et id, der er i konflikt med den lokale log. Importen blev afbrudt.';

  function makeProjectFile(project, issues) {
    const images = [];
    function describe(image) {
      if (!image) return null;
      images.push(image);
      const info = {size:image.size, type:image.type};
      if (image instanceof File) Object.assign(info, {name:image.name, lastModified:image.lastModified});
      return info;
    }
    const manifest = {
      project:{...project, logo:describe(project.logo)},
      issues:issues.map(issue => ({...issue, close:describe(issue.close), wide:describe(issue.wide)}))
    };
    const metadata = new TextEncoder().encode(JSON.stringify(manifest));
    const size = new DataView(new ArrayBuffer(4));
    size.setUint32(0, metadata.length);
    return new Blob([signature, size, metadata, ...images], {type:'application/octet-stream'});
  }

  async function readProjectFile(file) {
    function check(valid) {
      if (!valid) throw new Error(invalidFile);
    }
    const isText = value => typeof value === 'string';
    const hasText = value => isText(value) && value.trim().length > 0;
    const isDate = value => Number.isFinite(value) && Number.isFinite(new Date(value).getTime());
    const prefix = await file.slice(0, prefixSize).arrayBuffer();
    check(prefix.byteLength === prefixSize && new TextDecoder().decode(prefix.slice(0, signature.length)) === signature);
    const metadataSize = new DataView(prefix).getUint32(signature.length);
    let offset = prefixSize + metadataSize;
    check(metadataSize && offset <= file.size);
    let manifest;
    try {
      manifest = JSON.parse(await file.slice(prefixSize, offset).text());
    } catch {
      throw new Error(invalidFile);
    }

    function readImage(info) {
      if (info == null) return null;
      check(Number.isSafeInteger(info.size) && info.size >= 0 && info.size <= file.size - offset && isText(info.type));
      const blob = file.slice(offset, offset + info.size, info.type);
      offset += info.size;
      if (info.name === undefined) return blob;
      check(isText(info.name) && isDate(info.lastModified));
      return new File([blob], info.name, {type:info.type, lastModified:info.lastModified});
    }

    const project = manifest?.project;
    check(project && hasText(project.id) && hasText(project.name) && isDate(project.created) && Array.isArray(manifest.issues));
    project.logo = readImage(project.logo);
    const issueIds = new Set();
    for (const issue of manifest.issues) {
      check(issue && hasText(issue.id) && !issueIds.has(issue.id) && issue.projectId === project.id && isDate(issue.created));
      issueIds.add(issue.id);
      check(isText(issue.floor) && isText(issue.column) && Array.isArray(issue.types) && issue.types.every(hasText));
      check(['landmark','equipmentTag','comment'].every(key => issue[key] == null || isText(issue[key])));
      if (issue.history === undefined) issue.history = [];
      check(Array.isArray(issue.history));
      const noteIds = new Set();
      for (const note of issue.history) {
        check(note && hasText(note.id) && !noteIds.has(note.id) && isDate(note.at) && hasText(note.text));
        noteIds.add(note.id);
      }
      issue.close = readImage(issue.close);
      issue.wide = readImage(issue.wide);
    }
    check(offset === file.size);
    return manifest;
  }

  async function importProject(db, {project, issues}) {
    let added = false;
    let changed = false;
    let idConflict = false;
    let savedProject;
    try {
      await transaction(db, ['projects','issues','types'], 'readwrite', tx => {
        const projects = tx.objectStore('projects');
        const records = tx.objectStore('issues');
        const projectLookup = projects.get(project.id);
        projectLookup.onsuccess = () => {
          savedProject = projectLookup.result || project;
          if (!projectLookup.result) {
            added = true;
            projects.add(project);
          } else if (!savedProject.logo && project.logo) {
            savedProject.logo = project.logo;
            projects.put(savedProject);
            changed = true;
          }
        };
        for (const incoming of issues) {
          const lookup = records.get(incoming.id);
          lookup.onsuccess = () => {
            const local = lookup.result;
            if (!local) {
              records.add(incoming);
              changed = true;
              return;
            }
            const localNotes = new Map((local.history || []).map(note => [note.id, note]));
            const additions = [];
            for (const note of incoming.history) {
              const existing = localNotes.get(note.id);
              if (!existing) additions.push(note);
              else if (existing.text !== note.text || existing.at !== note.at) idConflict = true;
            }
            if (local.projectId !== project.id || idConflict) {
              idConflict = true;
              tx.abort();
              return;
            }
            if (additions.length) {
              local.history = [...localNotes.values(), ...additions].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
              records.put(local);
              changed = true;
            }
          };
        }
        const types = tx.objectStore('types');
        const importedTypes = new Map(issues.flatMap(issue => issue.types.map(label => [normalize(label), label])));
        for (const [key, label] of importedTypes) {
          const lookup = types.getKey(key);
          lookup.onsuccess = () => {
            if (lookup.result === undefined) types.add({key, label});
          };
        }
      });
    } catch (error) {
      if (idConflict) throw new Error(conflict);
      throw error;
    }
    const message = added ? 'Projekt importeret.' : changed ? 'Projekt opdateret med nye fejl og historiknoter fra filen.' : 'Projektet indeholder allerede alle fejl og historiknoter fra filen.';
    return {project:savedProject, message};
  }

  byId('export-project').onclick = run(async () => {
    const id = activeProject.id;
    const db = await database;
    let projectRead, issuesRead;
    await transaction(db, ['projects','issues'], 'readonly', tx => {
      projectRead = tx.objectStore('projects').get(id);
      issuesRead = tx.objectStore('issues').index('projectId').getAll(id);
    });
    const project = projectRead.result;
    const link = document.createElement('a');
    const url = URL.createObjectURL(makeProjectFile(project, issuesRead.result));
    link.href = url;
    link.download = project.name.replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 80) + '.anlaegslog';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    notice('Overfør projektfilen til den anden enhed, og vælg Importér projekt.');
  });

  const picker = byId('project-file');
  const importButton = byId('import-project');
  importButton.onclick = () => picker.click();
  picker.onchange = run(async () => {
    const file = picker.files[0];
    picker.value = '';
    if (!file) return;
    importButton.disabled = true;
    try {
      const data = await readProjectFile(file);
      const result = await importProject(await database, data);
      await showProject(result.project);
      notice(result.message);
    } catch (error) {
      if (error?.message !== invalidFile && error?.message !== conflict) throw error;
      notice(error.message);
    } finally {
      importButton.disabled = false;
    }
  });
})();
